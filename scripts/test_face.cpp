#include <cmath>
#include "../firmware/main/face.hpp"
#include <cassert>
#include <array>
int main(){
    std::array<uint16_t,360*360+2> frame{};
    auto* out=frame.data()+1;
    frame.front()=frame.back()=0xdead;
    using namespace minute;
    for(auto m : {Mood::Idle,Mood::Listen,Mood::Think,Mood::Speak,Mood::Error}){
        for(unsigned t=3840;t<4060;++t){
            for(int level : {0,50,100}){
                draw(out,{m,t,level,level,(t%2)==0});
                assert(frame.front()==0xdead && frame.back()==0xdead);
                assert(out[180*360+60] == 0xfc23); // orange in RGB565
            }
        }
    }
    // The same five white marks remain during listening and speaker playback.
    for(auto m : {Mood::Listen,Mood::Speak,Mood::Think}){
        Frame state{m,2000,55,0,true};
        state.micOpen=true;
        draw(out,state);
        for(int i=-2;i<=2;i++){
            float a=i*.104719755f;
            int x=180+int(151*sinf(a)),y=180+int(-151*cosf(a));
            assert(out[y*360+x]==out[29*360+180]);
        }
        if(m==Mood::Speak){
            auto live=out[29*360+180];
            state.micOpen=false;
            draw(out,state);
            assert(out[29*360+180]!=live);
        }
    }
    // Both eyes should close fully at the midpoint without losing the lid.
    for(int x : {123,237}){
        draw(out,{Mood::Idle,3800,0,0,true});
        auto ink=out[0];
        auto dark=[&](){
            int n=0;
            for(int y=125;y<195;++y)n+=out[y*360+x]==ink;
            return n;
        };
        assert(dark()>35);
        draw(out,{Mood::Idle,3950,0,0,true});
        assert(dark()>=5 && dark()<12);
    }
    // Compare the mouth alone, excluding the separate level meter.
    draw(out,{Mood::Speak,3950,0,0,true});
    auto quiet=frame;
    draw(out,{Mood::Speak,3950,100,0,true});
    unsigned diff=0;
    for(int y=210;y<275;++y)for(int x=125;x<235;++x)diff+=out[y*360+x]!=quiet[1+y*360+x];
    assert(diff>700);
}
