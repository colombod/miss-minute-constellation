#include "face.hpp"
#include <algorithm>
#include <cmath>

namespace minute {
namespace {
constexpr uint16_t rgb(unsigned c) {
    return ((c>>8)&0xf800) | ((c>>5)&0x7e0) | ((c>>3)&0x1f);
}
constexpr auto gold=rgb(0xffbf55),ivory=rgb(0xfff0cc),ink=rgb(0x32170e),orange=rgb(0xff871a),
               shade=rgb(0xeb580c),brass=rgb(0xa73409),rose=rgb(0xf3503b);
struct Dial {
    uint16_t *p;
    void oval(int x,int y,int rx,int ry,uint16_t c){
        if(rx<=0||ry<=0)return;
        for(int i=std::max(-ry,-y);i<=std::min(ry,359-y);++i){
            int w=int(rx*sqrtf(float(ry*ry-i*i))/ry+.5f);
            int a=std::max(0,x-w), b=std::min(359,x+w);
            if(a<=b)std::fill(p+360*(i+y)+a,p+360*(i+y)+b+1,c);
        }
    }
    void dot(int x,int y,int r,uint16_t c){oval(x,y,r,r,c);}
    void arc(int x,int y,int half,int rise,int width,uint16_t color,int slope=0){
        for(int u=-half;u<=half;++u)
            dot(x+u,y+rise*u*u/(half*half)+slope*u/half,width,color);
    }
    // Draw the pupil through the lid opening. Blinking moves the lids
    // over a fixed pupil, so its shape and gaze survive a half blink.
    void eye(int x,int y,int side,int gaze,int blink,Mood mood){
        bool hear=mood==Mood::Listen,think=mood==Mood::Think,error=mood==Mood::Error;
        int brow=think?side*10:hear?-6:error?-4:side*3;
        for(int i=-24;i<=26;++i){
            int tilt=error?8:3;
            dot(x+side*i,y-59+brow+7*i*i/625+tilt*i/25,3-(i+24)/23,ink);
        }
        int cx=gaze-side*4,cy=think?-10:hear?-3:0;
        int height=hear?45:think?35-side*6:39;
        // Stop short of the ellipse tips so the pen rounds off each end.
        for(int i=-37;i<=37;++i){
            int u=side*i;
            float arch=sqrtf(float(38*38-i*i))/38;
            int base=y-7*u/38;
            int low=base+int((hear?31:23)*arch);
            int high=base-int(height*arch);
            int closed=base+int(9*arch);
            high+=(closed-high)*blink/100;
            low+=(closed-low)*blink/100;
            int dx=i-cx;
            for(int j=high;j<=low;++j){
                int dy=j-y-cy;
                auto color=ivory;
                if(dx*dx*4+dy*dy<36*36){
                    color=ink;
                    if(std::abs(dx+5)+std::abs(dy+12)<6)color=ivory;
                }
                if(std::abs(i)>=36)color=ink;
                p[360*j+x+i]=color;
            }
            dot(x+i,high,3+(u>4),ink);
            dot(x+i,low,2,ink);
        }
        // Taper the outer corners into an upswept brush stroke.
        for(int i=0;i<15;++i)
            dot(x+side*(36+i),y-10-i*2/3+blink/20,4-i/4,ink);
    }
    void smile(int x,int y,int width,int curve,int tilt,int opening){
        for(int i=-width;i<=width;++i){
            int d=width*width-i*i;
            int top=y+(curve*d-tilt*i*width)/(width*width);
            int low=top+opening*d/(width*width);
            for(int j=top;j<low;++j){
                bool tongue=opening>=15 && j>y+curve+opening/2+(i+4)*(i+4)/34;
                p[j*360+x+i]=tongue?rose:ink;
            }
            int r=std::abs(i)>width-6?2:3;
            dot(x+i,top,r,ink);
            dot(x+i,low,r,ink);
        }
    }
    void paint(Frame f){
        const float t=f.ms*.001f;
        const bool hear=f.mood==Mood::Listen,talk=f.mood==Mood::Speak,think=f.mood==Mood::Think;
        std::fill(p,p+360*360,ink);
        dot(180,180,178,brass);
        dot(180,178,175,ivory);
        dot(180,178,170,ink);
        dot(180,178,166,shade);
        dot(180,174,162,gold);
        dot(180,178,159,orange);
        // Chunky hour indexes over a tangerine dial. The little sweep of
        // cream ticks shows that the assistant is preparing an answer.
        for(int i=0;i<60;++i){
            float a=i*.104719755f;
            float dx=sinf(a),dy=-cosf(a);
            auto color=i%5?brass:ink;
            if(think && (int(f.ms/30)+60-i)%60<5)color=ivory;
            if((f.micOpen||hear)&&(i<3||i>57))color=ivory;
            if(hear&&f.progress&&i*100<60*f.progress)color=ivory;
            if(i%5)dot(180+int(151*dx),180+int(151*dy),2,color);
            else{
                int end=i%15?141:136;
                for(int r=153;r>=end;r--)dot(180+int(r*dx),180+int(r*dy),i%15?4:5,color);
            }
        }
        auto wifi=f.joined?ink:brass;
        arc(180,57,10,4,1,wifi);arc(180,63,6,2,1,wifi);dot(180,69,2,wifi);
        if(!f.joined)for(int j=-9;j<=9;++j)dot(180+j,63-j,2,ink);
        int y=163+int(2*sinf(t*2))+(hear?-3:talk?2:0);
        int phase=int(f.ms%4570);
        int blink=std::max(0,100-std::abs(phase-3950));
        int gaze=think?10:hear?0:int(6*sinf(t*1.14f));
        for(int side:{-1,1}){
            eye(180+side*57,y,side,gaze,blink,f.mood);
            int cheek=180+side*93;
            oval(cheek,y+43,21,11,rgb(0xff6419));
            dot(cheek-9,y+42,2,brass);dot(cheek,y+47,2,brass);dot(cheek+9,y+40,2,brass);
        }
        for(int i=-7;i<=7;++i)dot(180+i,y+22-std::abs(i)/2,4,ink);
        if(think)smile(194,y+63,19,3,-4,0);
        else if(f.mood==Mood::Error)smile(180,y+74,27,-8,3,0);
        else if(hear)smile(180,y+56,31,9,0,0);
        else if(talk){
            int volume=std::clamp(f.level,0,100);
            int rounded=int((1+sinf(t*17))*volume/10);
            smile(180,y+49,42-rounded,12-rounded/2,2,volume*43/100);
        }else smile(184,y+52,43,14,6,0);
        if(hear||talk){
            // Time history of five real measurements. No idle animation.
            static int bars[5]{};
            if(!hear||f.stalled||!f.sound)std::fill_n(bars,5,0);
            else{
                std::move(bars+1,bars+5,bars);
                bars[4]=std::clamp(f.level,0,100);
            }
            for(int i=0;i<5;i++){
                int x=180+14*(i-2);
                int h=talk?f.level*(4-std::abs(i-2))/45:
                    f.stalled?0:f.speech?4+bars[i]*14/100:f.sound?2+bars[i]*5/100:0;
                auto color=talk?ink:f.stalled?rgb(0xa51022):f.speech?ivory:f.sound?ink:brass;
                for(int j=-h;j<=h;j+=2)dot(x,286+j,4,color);
            }
        }
    }
};
}
void draw(uint16_t *pixels,Frame f){Dial{pixels}.paint(f);}
}
