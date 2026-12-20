#pragma once
#include <atomic>
#include <cstdio>
#include <cstdint>

// Read-only status from an authenticated inbox poll. No command or agent name
// crosses this boundary. The badge never makes a permission decision here.
struct Roster {
    std::atomic<unsigned> at{0}, outgoing{0}, incoming{0};
    std::atomic<unsigned> display{0};
    void accept(const char *s,int64_t now){
        unsigned stamp=0,count=0,out=0,in=0;
        int reachable=0;
        char extra=0;
        at=0;
        if(std::sscanf(s,"%10u %3u %3d %3u %3u%c",&stamp,&count,&reachable,&out,&in,&extra)!=5||
           !stamp||stamp>now+10||now-stamp>=150||count>256||reachable< -1||
           reachable>int(count)||out>count||in>count)return;
        outgoing=out;
        incoming=in;
        display=(count<<10)|unsigned(reachable+1);
        at=stamp;
    }
    bool describe(char *dest,size_t cap,int64_t now) const{
        const unsigned stamp=at.load(),data=display.load();
        if(!stamp||stamp>now+10||now-stamp>=150)return false;
        const unsigned count=data>>10,health=data&1023;
        if(health)std::snprintf(dest,cap,"%u/%u agents reachable",health-1,count);
        else std::snprintf(dest,cap,"%u agents",count);
        return true;
    }
};
