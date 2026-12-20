#include <initializer_list>
#include "roster.hpp"
#include <cassert>
#include <cstring>
int main(){
    Roster r;
    char line[42];
    const int64_t now=1797760000;
    assert(!r.describe(line,sizeof(line),now));
    r.accept("1797760000 12 11 1 0",now);
    assert(r.describe(line,sizeof(line),now)&&!strcmp(line,"11/12 agents reachable"));
    assert(r.outgoing.load()==1&&r.incoming.load()==0);
    assert(!r.describe(line,sizeof(line),now+150));
    r.accept("1797760000 12 -1 1 0",now);
    assert(r.describe(line,sizeof(line),now)&&!strcmp(line,"12 agents"));
    for(auto invalid:{"", "1797760000 2 3 1 0","1797760000 2 2 3 0","1797760000 2 2 1 0x","1797760020 2 2 1 0"}){
        r.accept(invalid,now);
        assert(!r.describe(line,sizeof(line),now));
    }
}
