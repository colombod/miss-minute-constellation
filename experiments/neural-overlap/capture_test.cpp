#include "paired_capture.hpp"
#include <cassert>
#include <cstdio>
#include <random>
using paired::Result;
int main(int argc,char** argv){
    fd::Capture in{};
    paired::Encoder wire;
    if(argc==2 && !std::strcmp(argv[1],"--pipe")){
        for(uint32_t i=0;;i++){
            auto n=fread(&in,1,sizeof(in),stdin);
            if(!n&&feof(stdin)&&!(i&1))return 0;
            if(n!=sizeof(in))return 2;
            auto status=wire.feed(i,in);
            if(status==Result::broken)return 3;
            if(status==Result::ready){
                if(fwrite(wire.bytes,1,sizeof(wire.bytes),stdout)!=sizeof(wire.bytes)||fflush(stdout))return 4;
            }
        }
    }
    assert(argc==1);
    fd::Front original;
    assert(original.init(320));
    std::mt19937 rnd(1091);
    unsigned records=0;
    for(unsigned i=0;i<4096;i++){
        for(auto& x:in.tdm)x=i<2?INT16_MIN:i<4?INT16_MAX:static_cast<int16_t>(rnd());
        assert(wire.feed(i,in)==(i&1?Result::ready:Result::pending));
        assert(original.feed(in,[&](const int16_t *mr){
            const auto p=wire.bytes;
            for(int j=0;j<4;j++)assert(p[j]==uint8_t(records>>(8*j)));
            auto check=[&](int j,int v){
                assert(p[4+j*2]==uint8_t(v));
                assert(p[5+j*2]==uint8_t(uint16_t(v)>>8));
            };
            for(int j=0;j<320;j++){
                check(j,mr[2*j]);
                check(j+320,mr[2*j+1]);
            }
            records++;
            return true;
        }));
    }
    assert(records==2048);
    assert(wire.feed(4097,in)==Result::broken);
    assert(wire.feed(4096,in)==Result::broken);
    wire={};
    assert(wire.feed(0,in)==Result::pending);
    assert(wire.feed(0,in)==Result::broken);
    std::printf("%u records match fd::Front. Duplicate and missing DMA rejected. Encoder %zu bytes.\n",records,sizeof(wire));
}
