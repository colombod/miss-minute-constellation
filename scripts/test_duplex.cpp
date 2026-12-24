#include <cassert>
#include <vector>
#include <cmath>
#include <fstream>
#include "../firmware/main/duplex.hpp"

int main(){
    static_assert(!fd::behind(25,500)&&!fd::behind(23,505));
    static_assert(fd::behind(387,28875)&&fd::behind(818,62268));
    static_assert(!fd::behind(8967,180412));
    {
        fd::LocalMute v;
        for(int i=0;i<12;i++)assert(!v.risingVoice(20,87,345,76,109,409,false,417));
        assert(!v.risingVoice(15,105,241,74,103,478,false,245,true));
        assert(!v.risingVoice(64,124,216,243,144,485,false,123,true));
        assert(v.risingVoice(39,155,182,290,162,494,false,136,true));
        fd::LocalMute leak;
        for(int i=0;i<12;i++)assert(!leak.risingVoice(12,5,13,21,7,9,false,4));
        assert(!leak.risingVoice(74,118,168,96,261,388,false,179,true));
        assert(!leak.risingVoice(40,88,199,49,224,264,false,171,true));
    }
    {
        fd::LocalMute v;
        for(int i=0;i<12;i++)assert(!v.risingVoice(5,3,14,20,4,11,false,11));
        assert(!v.risingVoice(54,221,443,839,103,288,false,392));
        assert(v.risingVoice(52,96,575,490,86,215,false,521));
        fd::LocalMute echo;
        for(int i=0;i<12;i++)assert(!echo.risingVoice(3,2,15,55,9,3,false,11));
        assert(!echo.risingVoice(53,81,218,480,248,413,false,149,true));
        assert(!echo.risingVoice(35,62,126,451,251,338,false,99,true));
    }
    {
        // Upper harmonics of a quiet correction during loud playback.
        // A matched upper-band speaker hiss must not arm the soft path.
        for(bool external:{false,true}){
            fd::LocalMute v;
            fd::Spectrum s;
            for(int i=0;i<12;i++){
                s.bands[0][51]=i==6?14:0;
                s.bands[1][51]=i==6&&!external?1:0;
                assert(!v.update(s,true,false,false));
            }
            auto frame=[&](unsigned a,unsigned b,unsigned c,unsigned d,
                           unsigned e,unsigned f,unsigned g){
                s.bands[0][0]=a;s.bands[0][1]=b;s.bands[0][2]=c;s.bands[0][3]=d;
                s.bands[1][0]=e;s.bands[1][1]=f;s.bands[1][2]=g;
                return v.update(s,true,false,false);
            };
            assert(!frame(37,76,214,496,268,324,115));
            assert(frame(31,101,293,448,246,274,94)==external);
        }
    }
    {
        // Identical weak voiced frames after hiss, matched speaker
        // frication, or silence. Only external frication supports them.
        for(int source=0;source<3;source++){
            fd::LocalMute v;
            fd::Spectrum s;
            for(int i=0;i<12;i++){
                s.bands[0][20]=i==6&&source?45:0;
                s.bands[1][20]=i==6&&source==2?4:0;
                assert(!v.update(s,true,false,false));
            }
            s.bands[0][0]=34;s.bands[0][1]=90;
            s.bands[0][2]=125;s.bands[0][3]=93;
            assert(!v.update(s,true,false,false));
            assert(v.update(s,true,false,false)==(source==1));
            assert(!v.update(s,false,false,false));
            assert(!v.update(s,true,false,false));
            assert(!v.update(s,true,false,false));
        }
    }
    {
        fd::LocalMute v;
        // Partial upper-band masking from a missed interruption.
        for(int i=0;i<5;i++)assert(!v.risingVoice(22,138,614,88,171,309,true,466));
        assert(!v.risingVoice(43,164,521,235,151,252,false,533));
        assert(v.risingVoice(60,167,398,368,117,230,false,404,true));
    }
    {
        fd::Spectrum s;
        s.bands[0][0]=120;s.bands[0][1]=250;
        for(bool clear:{false,true}){
            fd::Residual r;
            r.independent=true;
            r.clearResidual=clear;
            for(int i=0;i<6;i++)assert(!r.vote(true,false,s));
            assert(r.vote(true,false,s)==clear);
            assert(r.vote(true,false,s));
            assert(!r.vote(true,true,s));
        }
    }
    {
        // Two frames from an unintended mute before a scheduled prompt.
        // Neither upper band clears the concurrent playback reference.
        fd::LocalMute v;
        for(int i=0;i<5;i++)assert(!v.risingVoice(4,1,9,16,8,5,false,9));
        assert(!v.risingVoice(65,145,318,328,157,371,false,378));
        assert(!v.risingVoice(41,138,233,168,159,361,false,319));
    }
    {
        fd::LocalMute v;
        for(int i=0;i<5;i++)assert(!v.risingVoice(19,99,147,118,122,267,false,202));
        assert(!v.risingVoice(30,89,297,140,109,467,false,295));
        assert(v.risingVoice(56,148,402,319,103,478,false,245,true));
        // A speaker-only low-band rise lacks independent support.
        for(int i=0;i<5;i++)assert(!v.risingVoice(4,1,9,16,8,5,false,9));
        assert(!v.risingVoice(35,149,439,399,226,455,false,540));
        assert(!v.risingVoice(28,131,545,233,167,325,false,451));
    }
    fd::Spectrum silence;
    {
        fd::LocalMute v;
        // Stationary sound, a bass impact, a vetoed onset and a single
        // rising frame cannot open the short path.
        for(int i=0;i<20;i++)assert(!v.risingVoice(50,150,300,150,10,20,false));
        for(int i=0;i<6;i++)assert(!v.risingVoice(5,15,12,16,30,30,false));
        assert(!v.risingVoice(155,154,325,133,148,405,false));
        assert(!v.risingVoice(160,99,225,77,134,409,false));
        assert(!v.risingVoice(65,171,443,454,82,126,true));
        assert(!v.risingVoice(65,171,443,454,82,126,false));
        // The impact is still in the background estimate.
        assert(!v.risingVoice(40,155,340,369,90,154,false));
        for(int i=0;i<12;i++)assert(!v.risingVoice(5,15,12,16,30,30,false));
        assert(!v.risingVoice(65,171,443,454,82,126,true));
        assert(!v.risingVoice(65,171,443,454,82,126,false));
        assert(v.risingVoice(40,155,340,369,90,154,false,0,true));
    }
    {
        // USB capture. Soft onset between count words, then the
        // narrow disturbance superimposed on the next spoken number.
        fd::LocalMute local;
        fd::Spectrum spec;
        auto frame=[&](int a,int b,int c,int d){
            auto m=spec.bands[0];
            m[0]=a;m[1]=b;m[2]=c;m[3]=d;
            return local.update(spec,true,false,false);
        };
        assert(!frame(6,42,171,68));
        spec.bands[0][5]=134;spec.bands[0][6]=154;
        assert(!frame(34,104,187,170));
        spec.bands[0][4]=78;spec.bands[0][5]=303;spec.bands[0][6]=133;
        assert(frame(35,125,226,170));
        assert(!local.update(spec,false,false,false));
        spec.bands[1][1]=100;
        assert(!frame(34,104,187,170));
        assert(!frame(35,125,226,170));
        fd::Residual r;
        r.independent=true;
        const int bands[][6]={
            {23,108,61,6,195,35},{21,127,217,2,287,133},{9,132,312,3,345,166},
            {12,116,325,6,355,187},{10,115,311,9,304,214},{12,89,136,4,265,108},
            {17,86,208,2,294,167},{19,45,127,10,231,109},{13,36,122,20,192,104},
            {17,30,101,37,180,115},{17,32,98,47,167,124},{11,57,111,82,176,151},
            {33,77,74,99,186,111}};
        for(auto &b:bands){
            for(int j=0;j<6;j++)spec.bands[j/3][j%3]=b[j];
            assert(!r.vote(true,false,spec));
        }
    }
    {
        fd::Residual gate;
        fd::Spectrum s;
        // First speaker-only false reduction, 20 ms frames 700..1020 ms.
        // Entries are mic low/mid, electrical low/mid, periodic vote.
        const unsigned frames[][5]={
            {7,44,45,183,0},{15,43,79,209,0},{18,45,85,223,0},{16,49,86,227,0},
            {14,51,84,230,0},{17,43,95,216,0},{16,39,111,102,0},{15,37,107,171,0},
            {14,34,110,136,0},{10,28,97,100,0},{7,27,84,85,1},{5,23,67,78,1},
            {2,22,34,78,1},{3,29,47,91,1},{4,15,37,67,1},{5,24,26,100,1},{3,16,33,59,1}};
        gate.speaker=true;
        for(const auto &f:frames){
            s.bands[0][0]=f[0];s.bands[0][1]=f[1];
            s.bands[1][0]=f[2];s.bands[1][1]=f[3];
            gate.independent=f[4];
            assert(!gate.vote(true,false,s));
            assert(gate.blocked==bool(f[4]));
        }
        // A narrow disturbance with a periodic residual must not
        // interrupt the count in a quiet inter-word gap.
        fd::Spectrum narrow;
        narrow.bands[0][0]=4;narrow.bands[0][1]=78;narrow.bands[0][2]=19;
        for(int i=0;i<100;i++)assert(!gate.vote(true,false,narrow));
        // High-band leakage from the badge cannot supply the missing
        // neighbour of a weak tone during playback.
        narrow.bands[0][0]=41;narrow.bands[0][1]=66;narrow.bands[0][2]=108;
        narrow.bands[1][0]=82;narrow.bands[1][1]=180;narrow.bands[1][2]=150;
        for(int i=0;i<100;i++)assert(!gate.vote(true,false,narrow));
        // Recent evidence cannot substitute for the delayed frames.
        s.bands[0][0]=120;s.bands[0][1]=250;
        for(int i=0;i<7;i++)assert(!gate.vote(true,false,s));
        assert(gate.vote(true,false,s));
        // During AFE convergence even loud raw frames are contaminated.
        // The aligned tail after the veto expires must stay blocked.
        for(int i=0;i<10;i++)assert(!gate.vote(true,true,s));
        assert(!gate.rawHistory);
        for(int i=0;i<5;i++)assert(!gate.vote(true,false,silence));
        gate.resetVotes();
        for(int i=0;i<10;i++)assert(!gate.vote(true,false,silence));
        gate.speaker=false;
        // A periodic AFE tail cannot trigger on silent raw microphones,
        // even at the last tick of a response or with one raw impulse.
        for(int i=0;i<30;i++)assert(!gate.vote(true,false,i==12?s:silence));
        assert(gate.blocked);
        gate.resetVotes();
        for(int i=0;i<7;i++)assert(!gate.vote(true,false,s));
        assert(gate.vote(true,false,s));
    }
    {
        fd::Room room;
        uint16_t bands[64]{};
        int16_t mono[480]{};
        auto block=[&](int rms,bool allowed){
            for(int i=0;i<12;i++){
                int level=i==5?rms*4:rms;
                bands[1]=level;
                for(int j=0;j<480;j++)mono[j]=(j/6)%2?level:-level;
                room.observe(bands,mono,allowed);
            }
        };
        auto detected=[&](int amplitude){
            fd::Residual path;
            fd::Spectrum raw;
            raw.bands[0][1]=200;
            for(int t=0;t<10;t++){
                for(int j=0;j<480;j++){
                    double phase=6.28318530718*(j+480*t)/120;
                    mono[j]=amplitude*(std::sin(phase)+.6*std::sin(3*phase));
                }
                path.check(mono,true,room.onset());
                if(path.vote(true,false,raw))return true;
            }
            return false;
        };
        assert(room.onset()==55);
        assert(!detected(50));
        block(0,true);
        assert(!room.ready);
        block(6,true);
        assert(room.onset()==25);
        assert(room.above(1,100)==100);
        assert(detected(50));
        for(int i=0;i<25;i++)block(350,false);
        assert(room.onset()==25);
        block(80,true);
        assert(room.onset()==25);
        block(80,true);
        assert(room.onset()>25&&room.onset()<160);
        for(int i=0;i<12;i++)block(80,true);
        assert(room.onset()==160);
        assert(!detected(50)&&detected(300));
        assert(!room.above(1,100)&&room.above(1,300)==300);
        for(int i=0;i<12;i++)block(0,true);
        assert(room.onset()==160);
        for(int i=0;i<8;i++)block(6,true);
        assert(detected(50));
        assert(room.onset()==25);
    }
    {
        fd::Near scoped;
        fd::Capture voice{};
        int16_t selected[480]{};
        scoped.vote();
        for(int i=0;i<41;i++){
            voice.tdm[1]=voice.tdm[3]=200+i;
            scoped.add(voice,0);scoped.add(voice,1);
            // Real badge mute drops after 5-8 ticks, and duck is false.
            assert(scoped.select(i<5,false,false,selected)==(i>=7&&i<40));
        }
        scoped.vote();
        scoped.cancel();
        assert(!scoped.select(false,false,false,selected));
        fd::Near near;
        fd::Capture in{};
        int16_t out[480]{};
        for(int i=1;i<=8;i++){
            in.tdm[1]=in.tdm[3]=i;
            near.add(in,0);near.add(in,1);
            assert(near.select(true,true,false,out)==(i==8));
        }
        assert(out[0]==3&&out[240]==3);
        in.tdm[0]=2000;
        near.add(in,0);near.add(in,1);
        assert(!near.select(true,true,false,out));
        assert(!near.select(false,true,false,out));
        fd::LocalMute h;
        assert(!h.envelope(26,375,279,417,false));
        assert(h.envelope(74,296,162,405,false));
    }
    {
        fd::LocalMute h;
        assert(!h.envelope(41,306,161,9,false));
        assert(h.envelope(41,193,629,347,false));
        assert(!h.envelope(32,374,257,268,true));
        assert(!h.envelope(74,312,282,378,false));
        assert(h.envelope(32,374,257,268,false));
        h={};
        assert(!h.envelope(47,372,193,8,false));
        assert(h.envelope(51,237,56,4,false));
    }
    {
        fd::LocalMute h;
        fd::Spectrum s;
        auto vote=[&](int l,int m,int u,int ref,bool echo=false){
            s.bands[0][0]=l;s.bands[0][1]=m;s.bands[0][2]=u;s.bands[1][1]=ref;
            return h.update(s,true,echo,false);
        };
        assert(!vote(49,316,531,342));
        assert(!vote(33,248,708,214,true));
        assert(!vote(33,248,708,214));
        assert(!vote(49,316,531,342));
        assert(vote(33,248,708,214));
    }
    {
        fd::LocalMute h;
        assert(!h.harmonics(true,true,false));
        assert(!h.harmonics(true,true,true));
        assert(!h.harmonics(true,false,false));
        assert(!h.harmonics(true,false,false));
        assert(h.harmonics(true,false,false));
        assert(!h.harmonics(false,true,false));
        assert(!h.harmonics(true,false,false));
        assert(h.harmonics(true,true,false));
    }
    for(int chunk:{160,256,320,480,512,1024}){
        fd::Front f;
        assert(f.init(chunk));
        fd::Capture in{};
        int16_t mono[480];
        std::vector<int16_t> expected(chunk);
        int chunks=0;
        assert(f.append(expected.data(),chunk));
        for(int n=0;n<1000;n++){
            for(int i=0;i<240;i++){
                int v=((n*240+i)*13)%20000-10000;
                in.tdm[i*4]=v;
                in.tdm[i*4+1]=v-5;
                in.tdm[i*4+2]=23000;
                in.tdm[i*4+3]=v+5;
            }
            bool ready=f.feed(in,[&](auto input){
                ++chunks;
                for(int i=0;i<chunk;i++){
                    assert(std::abs(input[2*i]-input[2*i+1])<=4);
                    expected.push_back(input[2*i+1]);
                }
                return f.append(expected.data()+expected.size()-chunk,chunk);
            });
            assert(ready);
            if(n%2){
                assert(expected.size()>=320);
                for(int i=0;i<320;i++)assert(f.fifo[(f.read+i)%fd::Front::capacity]==expected[i]);
                f.take(mono,320);
                expected.erase(expected.begin(),expected.begin()+320);
            }
        }
        assert(chunks==160000/chunk && f.refPeak==10000 && f.micPeak==10005);
    }
    // Independent full-convolution reference, including saturation and wraparound.
    const int taps[]={-26,-98,169,160,-688,177,1613,-1867,-2554,9812,19375,
                      9812,-2554,-1867,1613,177,-688,160,169,-98,-26};
    fd::Filter filter;
    int16_t samples[21]{};
    uint32_t filterSeed=7;
    for(int n=0;n<10000;n++){
        filterSeed=1664525u*filterSeed+1013904223u;
        std::move(samples+1,samples+21,samples);
        samples[20]=n<64?INT16_MAX:n<128?INT16_MIN:int16_t(filterSeed>>16);
        int total=0;
        for(int j=0;j<21;j++)total+=samples[j]*taps[j];
        assert(filter.sample(samples[20])==std::clamp(total/32768,-32768,32767));
    }
    fd::Output b{3,5,{}};
    b.mono[0]=-32768;b.mono[240]=32767;
    int32_t tx[480];
    std::ifstream vectors("contracts/duplex-vectors.txt");
    unsigned tag,current,submit,upstream,total=0;
    while(vectors>>tag>>current>>submit>>upstream){
        b.epoch=tag;
        assert(fd::render(b,current,0,false,tx)==bool(submit));
        ++total;
    }
    assert(total==16);
    b.epoch=3;
    assert(fd::render(b,3,0,false,tx)&&tx[0]==INT32_MIN&&tx[1]==tx[0]);
    assert(!fd::render(b,4,1,false,tx));
    assert(fd::render(b,3,1,true,tx)&&tx[0]==32767*4096);
    assert(fd::previous({2,4},3,7)==0);
    assert(fd::previous({3,4},3,7)==5);
    assert(fd::previous({3,4},3,259)==0);
    fd::Spectrum spectrum;
    fd::Capture tone{};
    for(int h=0;h<2;h++){
        for(int j=0;j<240;j++){
            int k=h*240+j;
            tone.tdm[4*j]=int(1000*cosf(6.2831853f*61*k/512));
            tone.tdm[4*j+1]=tone.tdm[4*j+3]=int(2000*sinf(6.2831853f*25*k/512));
        }
        spectrum.add(tone.tdm,h);
    }
    spectrum.measure();
    assert(spectrum.bands[0][6]>1400&&spectrum.bands[0][6]<1420);
    assert(spectrum.bands[1][15]>700&&spectrum.bands[1][15]<710);
    assert(!spectrum.bands[1][6]&&!spectrum.bands[0][15]);
    fd::SpeakerTail tail{};
    assert(!tail.tick(false)&&tail.evidence(true,false,false)==9);
    assert(tail.tick(true));
    for(unsigned i=0;i<34;i++){
        assert(tail.tick(false));
        assert(tail.evidence(true,false,false)==8);
        assert(tail.evidence(true,true,false)==11);
        assert(tail.evidence(false,true,true)==14);
    }
    assert(!tail.tick(false)&&tail.evidence(true,false,false)==9);
    assert(tail.tick(true));
    tail={};
    assert(!tail.tick(false));
    fd::LocalMute local{};
    fd::Spectrum bands;
    bands.bands[0][2]=bands.bands[0][3]=200;
    for(int i=0;i<50;i++)assert(!local.update(bands,true,false,true));
    assert(!local.update(bands,false,false,false));
    bands.bands[0][0]=60;
    bands.bands[0][1]=220;
    assert(!local.update(bands,true,false,false));
    assert(!local.update(bands,true,true,false));
    assert(!local.update(bands,true,true,false));
    assert(!local.update(bands,true,false,false));
    assert(local.update(bands,true,false,false));
    assert(!local.update(bands,false,false,false));
    bands.bands[0][1]=0;
    bands.bands[1][2]=bands.bands[1][3]=120;
    for(int i=0;i<100;i++)assert(!local.update(bands,true,false,true));
    fd::LocalMute gap{};
    fd::Spectrum vowel;
    vowel.bands[0][0]=50;
    vowel.bands[0][1]=160;
    for(int k=2;k<6;k++)vowel.bands[0][k]=300;
    vowel.bands[1][1]=11;
    for(int i=0;i<20;i++)assert(!gap.update(vowel,true,false,true));
    vowel.bands[1][1]=0;
    vowel.bands[0][5]=0;
    for(int i=0;i<20;i++)assert(!gap.update(vowel,true,false,true));
    vowel.bands[0][5]=300;
    assert(!gap.update(vowel,true,false,false));
    assert(gap.update(vowel,true,false,false));
    fd::LocalMute bass{};
    fd::Spectrum lowBands;
    lowBands.bands[0][1]=400;
    for(int i=0;i<20;i++)assert(!bass.update(lowBands,true,false,true));
    lowBands.bands[0][0]=42;
    lowBands.bands[0][2]=100;
    assert(!bass.update(lowBands,true,false,false));
    assert(bass.update(lowBands,true,false,false));
    for(int i=0;i<24;i++)assert(bass.update(lowBands,true,true,false));
    assert(!bass.update(lowBands,true,true,false));
    fd::Duck d;
    int16_t mono[480];
    for(int i=0;i<100;i++){
        std::fill_n(mono,480,i%3?600:0);
        assert(!d.update(true,true,false,mono));
    }
    std::fill_n(mono,480,600);
    for(int i=0;i<4;i++)assert(!d.update(true,true,false,mono));
    assert(d.update(true,true,false,mono));
    assert(!d.update(true,true,true,mono));
    for(int i=0;i<5;i++)assert(!d.update(i==4,true,false,mono));
    assert(!d.update(true,true,false,mono));
    assert(d.update(true,true,false,mono));
    fd::Duck weak;
    std::fill_n(mono,480,102);
    for(int i=0;i<50;i++)assert(!weak.update(true,true,false,mono));
    std::fill_n(mono,480,164);
    for(int i=0;i<4;i++)weak.update(true,true,false,mono);
    assert(weak.update(true,true,false,mono));
    fd::Residual residual;
    std::fill_n(mono,480,200);
    assert(!residual.check(mono,true));
    for(int i=0;i<400;i++)residual.reference[64+i]=600;
    assert(residual.check(mono,true));
    assert(!residual.check(mono,false));
    std::fill_n(mono,480,1200);
    assert(!residual.check(mono,true));
    fd::Startup startup;
    fd::Capture signal{};
    for(int i=0;i<240;i++)
        signal.tdm[4*i]=signal.tdm[4*i+1]=signal.tdm[4*i+3]=1200;
    for(int i=0;i<40;i++){
        startup.add(signal,0);startup.add(signal,1);
        bool match=startup.check(true);
        if(i<24)assert(match);
        if(i>=34)assert(!match&&startup.correlated);
    }
    // A half-sample delayed speaker must still veto a correlated rise.
    fd::Startup halfDelay;
    halfDelay.active=25;
    unsigned random=41;
    for(float &v:halfDelay.ref){
        random=random*1664525u+1013904223u;
        v=int(random>>20)-2048;
    }
    for(int i=0;i<80;i++)halfDelay.mic[i]=(halfDelay.ref[i+60]+halfDelay.ref[i+61])*.5f;
    assert(!halfDelay.check(true));
    assert(halfDelay.correlated&&halfDelay.dominant);
    fd::Residual noise;
    fd::Spectrum loud;
    loud.bands[0][1]=300;
    unsigned seed=123;
    for(int kind=0;kind<3;kind++){
        for(int tick=0;tick<100;tick++){
            for(int i=0;i<480;i++){
                seed=1664525u*seed+1013904223u;
                mono[i]=kind==0?int(seed>>19)-4096:
                    kind==1?1500*std::sin((tick*480+i)*.12):
                    (tick%12==0&&i==42?16000:0);
            }
            noise.check(mono,true);
            assert(!noise.vote(true,false,loud));
        }
    }
    noise.resetVotes();
    noise.independent=true;
    for(int i=0;i<7;i++)assert(!noise.vote(true,false,loud));
    assert(noise.vote(true,false,loud));
    assert(!noise.vote(false,false,silence));
    assert(!noise.vote(true,false,loud));
    assert(!noise.vote(true,true,silence));
}
