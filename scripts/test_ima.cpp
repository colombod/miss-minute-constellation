#include "../firmware/main/ima.hpp"
#include <cstdio>
int main(int argc,char **argv){
    uint8_t input[961],wire[244],decoded[961];
    if(argc==2 && std::strcmp(argv[1],"--decode")==0){
        while(fread(wire,1,sizeof(wire),stdin)==sizeof(wire)){
            if(wire[3]>88)return 1;
            ima::convert<false>(wire,decoded);
            fwrite(decoded,1,sizeof(decoded),stdout);
        }
        return 0;
    }
    while(fread(input,1,961,stdin)==961){
        ima::convert<true>(input,wire);
        ima::convert<false>(wire,decoded);
        fwrite(wire,1,sizeof(wire),stdout);
        fwrite(decoded,1,sizeof(decoded),stdout);
    }
}
