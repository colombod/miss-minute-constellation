#pragma once
#include <cstdint>

namespace idle_power {
constexpr uint32_t idleMs=300000, periodMs=45000;
constexpr uint32_t reconnectMs=8000, minimumNapMs=5000;

struct State {
    uint32_t now, lastActivity, nextPoll, networks;
    bool background, occupied, fetching, unacknowledged, usingInbox, ready, polled, pending;
};

// The clock starts at zero on every deep-sleep wake. An empty timer poll
// must not restart the five-minute foreground interval.
constexpr uint32_t nap(const State &s){
    if(s.occupied||s.fetching||s.unacknowledged)return 0;
    if(!s.background && uint32_t(s.now-s.lastActivity)<idleMs)return 0;
    if(!s.usingInbox)return periodMs;
    if(!s.ready){
        // Allow a complete rotation through saved networks before retrying.
        if(s.background && s.now<20000u*(s.networks?s.networks:1u)+5000u)return 0;
        return periodMs;
    }
    // Keep a pending response on the normal fast poll path. When reconnecting,
    // wait for an actual poll, not just the Wi-Fi association.
    if(!s.polled||s.pending)return 0;
    if(s.background)
        return s.now+minimumNapMs<periodMs?periodMs-s.now:minimumNapMs;
    const int32_t remaining=int32_t(s.nextPoll-s.now);
    if(remaining<int32_t(reconnectMs+minimumNapMs))return 0;
    return uint32_t(remaining)-reconnectMs;
}
}
