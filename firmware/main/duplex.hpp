#pragma once
#include <algorithm>
#include <cstdint>
#include <cstdlib>
#include <cstring>
#include "spectrum.hpp"

namespace fd {
constexpr int frame=240, samples=320, maxChunk=1024;
// One uplink frame per 20 ms. Allow scheduling jitter in each half-second window.
constexpr bool behind(unsigned frames,unsigned elapsedMs){
    return frames*20u*4u<elapsedMs*3u;
}
struct Capture { int16_t tdm[frame*4]; };
struct Output { unsigned epoch,seq; int16_t mono[frame*2]; unsigned response=0; };
struct Receipt { unsigned epoch,seq; };
inline unsigned previous(Receipt r,unsigned epoch,unsigned tick){
    return r.epoch==epoch && r.seq<tick && tick-r.seq<=254 ? r.seq+1 : 0;
}
inline bool render(const Output &out,unsigned epoch,int half,bool duck,int32_t *stereo){
    if(out.epoch!=epoch)return false;
    for(int i=0;i<frame;i++){
        const int32_t sample=out.mono[half*frame+i];
        stereo[2*i]=stereo[2*i+1]=sample*(duck?4096:65536);
    }
    return true;
}

// Same 21-tap low-pass filter and fractional phase for mic and reference.
// Hamming windowed sinc, cutoff 7080 Hz at 24 kHz. Keep history across DMA.
struct Filter {
    // Pair the symmetric taps without duplicating the sample history.
    int16_t history[21]{};
    int pos=0;
    int sample(int16_t input){
        static constexpr int weights[]={-26,-98,169,160,-688,177,1613,-1867,-2554,9812,19375};
        history[pos]=input;
        int right=pos;
        if(++pos==21)pos=0;
        int left=pos,sum=0;
        for(int i=0;i<10;i++){
            sum+=weights[i]*(int(history[left])+history[right]);
            if(++left==21)left=0;
            if(--right<0)right=20;
        }
        sum+=weights[10]*history[left];
        return std::clamp(sum/32768,-32768,32767);
    }
};

// Compare the processed signal with its own time-aligned speaker reference.
// Six-sample means at 4 kHz. Scan 80..112 ms around the observed AFE delay.
// Keep both histories current even without VAD. No audio is withheld here.
struct Residual {
    unsigned voiced=0;
    bool independent=false,speaker=false,clearResidual=false;
    unsigned rawHistory=0;
    bool blocked=false;
    unsigned threshold=55;
    // AFE output lags the raw microphones. Test its own clock against
    // delayed reference, never against the speaker playing 100 ms later.
    bool periodic(const float *signal) const {
        float energy=0,prior=0,dot2=0,power2=0;
        for(int i=50;i<130;i++){
            energy+=signal[i]*signal[i];
            if(i<129){
                const float neighbours=signal[i-1]+signal[i+1];
                dot2+=neighbours*signal[i];power2+=neighbours*neighbours;
            }
            prior+=signal[i-9]*signal[i-9];
        }
        if(energy<80*threshold*threshold)return false;
        // A sinusoid has x[n-1]+x[n+1] proportional to x[n].
        if(dot2*dot2>=.998f*power2*(energy-signal[129]*signal[129]))return false;
        // A voiced period at 80..444 Hz, with enough variation to reject
        // a stationary tone. Require a positive, normalized match.
        for(int lag=9;lag<=50;lag++){
            float dot=0;
            for(int i=50;i<130;i++)dot+=signal[i]*signal[i-lag];
            if(dot>0&&dot*dot>.36f*energy*prior)return true;
            if(lag<50)prior+=signal[49-lag]*signal[49-lag]-signal[129-lag]*signal[129-lag];
        }
        return false;
    }
    float reference[848]{},clean[400]{},projected[170]{};
    void add(const Capture &in,int half){
        if(!half)memmove(reference,reference+80,768*sizeof(float));
        for(int i=0;i<40;i++){
            int sum=0;
            for(int j=0;j<6;j++)sum+=in.tdm[4*(i*6+j)];
            reference[768+half*40+i]=float(sum)/6;
        }
    }
    bool check(const int16_t *mono,bool speech,unsigned onset=55){
        threshold=onset;
        independent=speaker=clearResidual=false;
        memmove(clean,clean+80,320*sizeof(float));
        for(int i=0;i<80;i++){
            int sum=0;
            for(int j=0;j<6;j++)sum+=mono[i*6+j];
            clean[320+i]=float(sum)/6;
        }
        if(!speech)return false;
        float power=0,energy=0;
        for(int j=0;j<400;j++){
            power+=clean[j]*clean[j];
            energy+=reference[j]*reference[j];
        }
        if(power<=400*10*10)return false;
        // Room silence is not the residual echo floor. Raise the
        // minimum with delayed electrical activity, even for a quiet room.
        float refPower=energy;
        for(int i=400;i<528;i++)refPower+=reference[i]*reference[i];
        threshold=std::max(threshold,std::min(55u,unsigned(.45f*sqrtf(refPower/528))));
        // Find the best normalized match, not the first weak match.
        // Project it out only for classification. Preserve the AFE samples.
        float best=0,gain=0;
        int offset=0;
        for(int i=0;i<=128;i++){
            if(energy>400*3*3){
                float cross=0;
                for(int j=0;j<400;j++)cross+=reference[i+j]*clean[j];
                if(cross*cross>best*energy){
                    best=cross*cross/energy;
                    gain=cross/energy;
                    offset=i;
                }
            }
            if(i<128)energy+=reference[i+400]*reference[i+400]-reference[i]*reference[i];
        }
        const bool matched=best>.0484f*power;
        float remaining=power-best;
        // Even a weakly correlated speaker can survive a two-tap fit.
        // Never treat periodic residual energy as independent by itself.
        speaker=matched||refPower>528*10*10;
        if(!matched)independent=periodic(clean+270)||periodic(clean+230);
        else if(best<.8f*power){
            // Delays are rarely an integer number of samples. Fit the
            // adjacent tap orthogonal to the best tap, in either direction.
            float improvement=0,a=gain,b=0;
            int adjacent=offset;
            for(int j:{offset-1,offset+1}){
                if(j<0||j>128)continue;
                float xx=0,xy=0,yy=0,yz=0;
                for(int i=0;i<400;i++){
                    const float x=reference[i+offset],y=reference[i+j];
                    xx+=x*x;xy+=x*y;yy+=y*y;yz+=y*clean[i];
                }
                if(xx<=0)continue;
                const float norm=yy-xy*xy/xx,cross=yz-gain*xy;
                if(norm>yy*.001f&&cross*cross>improvement*norm){
                    improvement=cross*cross/norm;
                    adjacent=j;b=cross/norm;a=gain-b*xy/xx;
                }
            }
            if(best+improvement<.8f*power){
                remaining-=improvement;
                for(int i=230;i<400;i++)projected[i-230]=clean[i]-a*reference[i+offset]-b*reference[i+adjacent];
                independent=periodic(projected+40)||periodic(projected);
            }
        }
        // Require >=80 RMS and residual energy above 1/16 of the
        // delayed speaker window. Preserve the adaptive room floor.
        clearResidual=independent&&remaining>=400.f*std::max(80u,threshold)*std::max(80u,threshold)
                      &&16*remaining>refPower;
        return matched&&power<=400*350*350;
    }
    void resetVotes(){rawHistory=voiced=0;}
    bool vote(bool playing,bool cold,const Spectrum &s){
        // AFE arrives 80..112 ms late and periodicity uses up to 42.5 ms
        // of signal. Look back 4..8 ticks, not at the newest raw frame.
        const auto *mic=s.bands[0],*ref=s.bands[1];
        const unsigned low=s.room.above(0,mic[0]),mid=s.room.above(1,mic[1]);
        // A narrow modulated tone can pass the periodic test. For a weak
        // fundamental require energy in an adjacent speech band too.
        const unsigned upper=s.room.above(2,mic[2]);
        const bool spread=mid>=160||low>=12u+ref[0]/2u||upper>=45u+ref[2]/2u;
        // A sustained bass rumble can be periodic. Do not count
        // bass-dominated frames as independent speech support.
        const bool excess=spread&&(low>=12||mid>=160)&&low<=2*mid&&low+mid>=60&&
            (low>12u+std::max(ref[0]/4u,ref[1]/10u)||10*mid>400u+6u*ref[1]);
        // Cold-start leakage is ineligible on both clocks. Otherwise a
        // raw echo from convergence reappears as support after hold ends.
        rawHistory=playing&&!cold?((rawHistory<<1)|unsigned(excess))&511u:0;
        // The electrical reference falls before the delayed AFE output.
        // Keep requiring mic support through pauses and the playout tail.
        // This path is not consulted for ordinary open-mic listening.
        const bool eligible=independent&&__builtin_popcount(rawHistory>>4)>=2;
        blocked=playing&&!cold&&independent&&!eligible;
        voiced=playing&&!cold?((voiced<<1)|unsigned(eligible))&63u:0;
        // Two consecutive voiced frames may preempt the third vote only
        // with sustained raw support and strong post-projection energy.
        const bool fast=clearResidual&&(voiced&3)==3&&__builtin_popcount(rawHistory>>4)>=3;
        return eligible&&(fast||__builtin_popcount(voiced)>=3);
    }
};

// Match the approximate 100 ms AFE latency. The selected frame must
// already have 40 ms of quiet reference before it, and quiet since.
struct Near {
    // A reply-scoped cut can retire the TX owner before eight quiet frames.
    // Track the relay confirmation interval independently of codec state.
    unsigned confirming=0;
    void vote(){confirming=40;quiet=0;}
    void cancel(){confirming=quiet=0;}
    int16_t history[6][480]{};
    unsigned slot=0,quiet=0,reference=0;
    void add(const Capture &in,int half){
        if(!half)reference=0;
        for(int i=0;i<frame;i++){
            auto p=in.tdm+4*i;
            reference+=std::abs(int(p[0]));
            history[slot][half*frame+i]=(int(p[1])+p[3])/2;
        }
    }
    bool select(bool mute,bool overlap,bool echo,int16_t *mono){
        slot=(slot+1)%6;
        const bool scoped=confirming!=0;
        if(scoped)--confirming;
        quiet=(scoped||(mute&&overlap))&&!echo&&reference<=480*3?std::min(quiet+1,8u):0;
        if(quiet<8)return false;
        std::copy_n(history[slot],480,mono);
        return true;
    }
};

struct Front {
    Near near;
    Residual residual;
    Spectrum spectrum;
    static constexpr int capacity=4096;
    alignas(16) int16_t input[2*maxChunk]{};
    int16_t fifo[capacity]{};
    Filter filters[3];
    int chunk=0,used=0,read=0,write=0,available=0,prior=0;
    unsigned refPeak=0,micPeak=0,gaps=0;
    bool started=false;
    bool init(int size){
        if(size<=0||size>maxChunk)return false;
        chunk=size;
        return true;
    }
    template<class Process>
    bool feed(const Capture &in,Process process){
        for(int i=0;i<frame;i+=3){
            int filtered[3][3];
            for(int j=0;j<3;j++){
                auto slot=in.tdm+4*(i+j);
                for(int c=0;c<3;c++){
                    int value=slot[c==0?1:c==1?3:0];
                    auto &peak=c==2?refPeak:micPeak;
                    peak=std::max(peak,unsigned(std::abs(value)));
                    filtered[c][j]=filters[c].sample(value);
                }
            }
            for(int j:{0,2}){
                // The AFE consumes mic + reference. Round each filtered
                // channel before averaging to preserve the original samples.
                auto resample=[&](int c){return (2*filtered[c][j]+filtered[c][1])/3;};
                input[2*used]=(resample(0)+resample(1))/2;
                input[2*used+1]=resample(2);
                if(++used==chunk){
                    if(!process(input))return false;
                    used=0;
                }
            }
        }
        return true;
    }
    bool append(const int16_t *data,int n){
        if(!data||n<=0||n>capacity-available)return false;
        for(int i=0;i<n;i++){
            fifo[write]=data[i];
            write=(write+1)%capacity;
        }
        available+=n;
        return true;
    }
    void take(int16_t *mono,int reserve){
        if(available<(started?samples:reserve)){
            if(started)gaps++;
            started=false;
            prior=0;
            memset(mono,0,480*sizeof(int16_t));
            return;
        }
        started=true;
        for(int i=0;i<samples;i+=2){
            const int a=fifo[read],b=fifo[(read+1)%capacity];
            read=(read+2)%capacity;
            *mono++=prior;
            *mono++=(prior+2*a)/3;
            *mono++=(2*a+b)/3;
            prior=b;
        }
        available-=samples;
    }
};

// Cold-start leakage from AEC can itself sound like speech. Compare the
// raw, synchronous ADC channels at 4 kHz over 0..40 ms of reference history.
// Only cold start has a hold. Later matches veto the synchronous
// spectral vote for this frame alone, never the delayed AFE stream.
struct Startup {
    float ref[240]{},mic[80]{};
    unsigned active=0,hold=0;
    bool correlated=false,dominant=false;
    void add(const Capture &in,int half){
        if(!half)memmove(ref,ref+80,160*sizeof(float));
        for(int i=0;i<40;i++){
            int m=0,r=0;
            for(int j=0;j<6;j++){
                auto p=in.tdm+4*(i*6+j);
                m+=int(p[1])+p[3];r+=p[0];
            }
            ref[160+half*40+i]=float(r)/6;
            mic[half*40+i]=float(m)/12;
        }
    }
    bool check(bool selected){
        if(hold)--hold;
        correlated=dominant=false;
        float energy=0,power=0;
        for(int j=0;j<80;j++){
            energy+=ref[j]*ref[j];
            power+=mic[j]*mic[j];
        }
        constexpr float audible=80*30*30;
        // Advance on selected speaker frames, even at minimum gain.
        // A quiet reply must not leave the AFE in startup indefinitely.
        if(selected&&active<25)++active;
        if(power>audible){
            // A half-sample delay at 4 kHz can hide a strong echo from
            // integer lags. Reuse adjacent dot products and a sliding
            // energy sum instead of scanning the microphone twice.
            float halfPower=0,previousCross=0;
            auto pairEnergy=[this](int j){
                const float pair=ref[j]+ref[j+1];
                return pair*pair;
            };
            for(int j=0;j<80;j++)halfPower+=pairEnergy(j);
            for(int i=0;i<=160;i++){
                if(energy>80*3*3){
                    float cross=0;
                    for(int j=0;j<80;j++)cross+=ref[i+j]*mic[j];
                    const float pair=cross+previousCross;
                    const bool half=i&&halfPower>80*6*6&&pair*pair>.80f*halfPower*power;
                    previousCross=cross;
                    if(half||cross*cross>(active<25 ? .4225f : .32f)*energy*power){
                        correlated=true;
                        if(active<25&&selected)hold=10;
                        // A weak match is common while both sources are
                        // active. Preserve the stronger echo veto separately.
                        dominant=half||cross*cross>.80f*energy*power;
                        if(dominant||active<25)break;
                    }
                }else previousCross=0;
                if(i>0&&i<160)halfPower+=pairEnergy(i+79)-pairEnergy(i-1);
                if(i<160)energy+=ref[i+80]*ref[i+80]-ref[i]*ref[i];
            }
        }
        return hold!=0;
    }
};

// A decaying impact can keep VAD high long after it ends. Require 100 ms
// of sustained energy as corroboration, independent of the VAD hangover.
struct Duck {
    unsigned run=0,hold=0,index=0,votes=0,power=0;
    uint32_t history[5]{};
    bool update(bool speech,bool playing,bool echo,const int16_t *mono){
        if(!playing||echo){run=hold=votes=0;return false;}
        uint64_t energy=0;
        for(int i=0;i<480;i++)energy+=uint32_t(int(mono[i])*mono[i]);
        power=energy/480;
        history[index++%5]=power;
        const uint32_t peak=*std::max_element(history,history+5);
        run=power>30*30&&power>=peak/4?run+1:0;
        // Require VAD during the sustained signal, not just on its last tick.
        votes=run&&speech?votes+1:0;
        // Qualify over 100 ms so a low-level residual cannot open a hold
        // solely because it is steady. Keep short dips in a spoken syllable.
        uint64_t total=0;
        for(auto p:history)total+=p;
        if(votes>=3&&run>=5&&total>=5*150*150)hold=10;
        else if(hold)--hold;
        return hold!=0;
    }
};
}
