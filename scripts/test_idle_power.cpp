#include "../firmware/main/idle_power.hpp"
#include <initializer_list>
#include <cassert>
using namespace idle_power;
int main(){
    State state{idleMs-1,0,idleMs+25000,3,false,false,false,false,true,true,true,false};
    assert(!nap(state));
    ++state.now;
    assert(nap(state)==17000);
    for(auto flag:{&State::occupied,&State::fetching,&State::unacknowledged,&State::pending}){
        state.*flag=true;
        assert(!nap(state));
        state.*flag=false;
    }
    state.nextPoll=state.now+4000;
    assert(!nap(state)); // A check is almost due, stay awake for it.
    state.lastActivity=0xfffffff0u;
    state.now=state.lastActivity+idleMs;
    state.nextPoll=state.now+periodMs;
    assert(nap(state)==periodMs-reconnectMs);
    state={8500,0,0,3,true,false,false,false,true,true,false,false};
    assert(!nap(state)); // Connected, but still waiting for an inbox response.
    state.polled=true;
    assert(nap(state)==36500);
    state.now=44000;
    assert(nap(state)==minimumNapMs);
    state.pending=true;
    assert(!nap(state));
    state.pending=false;
    state.ready=false;
    assert(!nap(state));
    state.now=65000;
    assert(nap(state)==periodMs);
    state.usingInbox=false;
    assert(nap(state)==periodMs);
    state.lastActivity=state.now;
    state.background=false;
    assert(!nap(state)); // A touch or a playable message restores foreground time.
}
