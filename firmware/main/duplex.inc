// The task running voice() owns the link and signal processor. Only the two
// short-lived workers touch I2S. A fixture substitutes both ends, never opens
// the codec, and only uses a Gateway in explicitly isolated check mode.
static_assert(BSP_AUDIO_VOICE_MIC_SLOT==1 && BSP_AUDIO_VOICE_SECOND_MIC_SLOT==3 &&
              BSP_AUDIO_VOICE_REFERENCE_SLOT==0 && BSP_AUDIO_VOICE_RX_CHANNELS==4);
#ifdef MINUTE_FROZEN_DUPLEX
#include "frozen_duplex.inc"
#endif
#ifdef MINUTE_RESPONSE_SCOPE
#include "scoped_worker.inc"
#endif
struct Duplex {
#ifdef MINUTE_RESPONSE_SCOPE
    ScopedWorker scope;
    bool useScope=false;
#endif
#ifdef MINUTE_FROZEN_DUPLEX
    FrozenDuplex frozen;
#endif
    fd::Front *front=nullptr;
    const esp_afe_sr_iface_t *afe=nullptr;
    esp_afe_sr_data_t *state=nullptr;
    bool speech=false;
    unsigned fetched=0,stalled=0;
    int reserve=0;
    uint8_t events[600]{};
    QueueHandle_t rx=nullptr,tx=nullptr,receipts=nullptr;
    std::atomic<bool> done{false},reading{false},writing{false},failed{false},duck{false};
    std::atomic<unsigned> epoch{1};
    unsigned fixture=0,rxLost=0,txLost=0,rxCore=9,txCore=9,peakUs=0,ducks=0,firstDuck=0;
    unsigned submitted=0,received=0;
    // Coordinator wall time includes preemption. Subtract only the two
    // RX waits. Keep the legacy half-frame peak separate in lab traces.
    int64_t frameStart=0;
    unsigned waited=0,servicePeak=0;
    unsigned filterUs=0,afeUs=0,analysisUs=0;
#ifdef MINUTE_DSP_AB
    struct Row {uint32_t wait,feed,residual,bridge,fft,decision,service,elapsed,rx,tx;};
#ifdef MINUTE_SHADOW
    static constexpr unsigned rowLimit=1403;
#else
    static constexpr unsigned rowLimit=600;
#endif
    Row *rows=nullptr;
    unsigned rowCount=0,rxDepth=0;
    unsigned txPeak=0,txBlocks=0;
    unsigned minInternal=~0u,minExternal=~0u;
    int64_t afterFeed=0,afterResidual=0;
    int nlp=-1;
    unsigned previousVotes=0;
    bool tailProbe=false;
    int16_t *recording=nullptr;
    unsigned recordFrames=0;
#endif
    bool owns=false,opened=false;
    fd::Duck candidate{};
    fd::LocalMute local{};
    WirelessHold guard{};
    bool wireless=false;
    fd::SpeakerTail tail{};
    unsigned evidence()const{return tail.evidence(speech,duck.load(),echo);}
    unsigned drain=0;
    std::atomic<bool> muted{false};
    fd::Startup startup{};
    bool echo=false,residualMatch=false,selected=false;
    bool start(unsigned frames){
        fixture=frames;
        front=static_cast<fd::Front*>(heap_caps_aligned_alloc(16,sizeof(fd::Front),MALLOC_CAP_8BIT));
        if(!front)return false;
        new(front) fd::Front{};
        // srmodel_load registers static pointers into the read-only app image.
        // Keep one model directory for the process. AFE state is per call.
        static auto *models=srmodel_load(minuteVad);
        char *model=models?esp_srmodel_filter(models,ESP_VADN_PREFIX,nullptr):nullptr;
        if(!model)return false;
        auto *cfg=afe_config_init("MR",models,AFE_TYPE_FD,AFE_MODE_LOW_COST);
        if(!cfg)return false;
        cfg->aec_nlp_level=AEC_NLP_LEVEL_NORMAL;
#ifdef MINUTE_DSP_AB
        rows=static_cast<Row*>(heap_caps_calloc(rowLimit,sizeof(Row),MALLOC_CAP_SPIRAM|MALLOC_CAP_8BIT));
        if(!rows){afe_config_free(cfg);return false;}
        if(nlp>=0)cfg->aec_nlp_level=nlp?AEC_NLP_LEVEL_AGGR:AEC_NLP_LEVEL_NORMAL;
#endif
        cfg->aec_init=true;
        cfg->aec_mode=AEC_MODE_FD_LOW_COST;
        cfg->ns_init=false;
        cfg->agc_init=false;
        cfg->vad_init=true;
        cfg->vad_model_name=model;
        cfg->vad_mode=VAD_MODE_0;
        cfg->vad_min_speech_ms=96;
        cfg->vad_min_noise_ms=100;
        cfg->vad_mute_playback=false;
        cfg->wakenet_init=false;
        cfg->memory_alloc_mode=AFE_MEMORY_ALLOC_MORE_PSRAM;
        cfg->afe_perferred_core=0;
        cfg->afe_perferred_priority=5;
#ifdef MINUTE_DSP_AB
        message("MMA1 FDPROFILE %u %u %u\n",unsigned(cfg->aec_nlp_level),unsigned(cfg->aec_filter_length),unsigned(cfg->vad_min_speech_ms));
#endif
        afe=esp_afe_handle_from_config(cfg);
        if(afe)state=afe->create_from_config(cfg);
        afe_config_free(cfg);
        if(!state||afe->get_feed_channel_num(state)!=2||afe->get_samp_rate(state)!=16000||
           afe->get_fetch_channel_num(state)!=1||!front->init(afe->get_feed_chunksize(state)))return false;
        int n=afe->get_fetch_chunksize(state);
        if(n<=0||n>fd::maxChunk)return false;
        reserve=n+fd::samples;
        constexpr unsigned external=MALLOC_CAP_SPIRAM|MALLOC_CAP_8BIT;
        rx=xQueueCreateWithCaps(6,sizeof(fd::Capture),external);
        tx=xQueueCreateWithCaps(3,sizeof(fd::Output),external);
        receipts=xQueueCreateWithCaps(6,sizeof(fd::Receipt),external);
        if(!rx||!tx||!receipts)return false;
        if(!fixture){
            if(bsp_extra_audio_session_release(BSP_EXTRA_AUDIO_OWNER_RECORDER)!=ESP_OK)return false;
            owns=bsp_extra_audio_session_acquire(BSP_EXTRA_AUDIO_OWNER_XIAOZHI)==ESP_OK;
            if(!owns){bsp_extra_audio_session_acquire(BSP_EXTRA_AUDIO_OWNER_RECORDER);return false;}
            opened=bsp_audio_voice_open(rate,true)==ESP_OK;
            if(!opened)return false;
#ifdef MINUTE_ACOUSTIC_LAB
            if(testProfile!=3){
                auto codec=bsp_audio_codec_voice_microphone_init();
                if(!codec||esp_codec_dev_set_in_gain(codec,(testProfile&1)?24.f:30.f)!=ESP_CODEC_DEV_OK||
                   esp_codec_dev_set_in_channel_gain(codec,ESP_CODEC_DEV_MAKE_CHANNEL_MASK(2),
                      (testProfile&2)?24.f:0.f)!=ESP_CODEC_DEV_OK)return false;
            }
#endif
        }
#ifdef MINUTE_FROZEN_DUPLEX
        if(recording&&!frozen.start(recordFrames))return false;
#endif
#ifdef MINUTE_RESPONSE_SCOPE
        if(useScope&&!scope.start())return false;
#endif
        writing=true;
        if(xTaskCreatePinnedToCoreWithCaps([](void *ctx){
            auto *d=static_cast<Duplex*>(ctx);
            d->playback();
#if (defined(MINUTE_GATE_D) || defined(MINUTE_SHADOW)) && defined(MINUTE_RESPONSE_SCOPE)
#if defined(MINUTE_HISTORY) && defined(MINUTE_GATE_D)
            d->scope.txUs=ScopedWorker::runtime();
#endif
            d->scope.txStack=uxTaskGetStackHighWaterMark(nullptr);
#endif
            d->writing=false;
            vTaskDeleteWithCaps(nullptr);
        },"minute_tx",7168,this,6,nullptr,0,external)!=pdPASS){writing=false;return false;}
        reading=true;
        if(xTaskCreatePinnedToCore([](void *ctx){
            auto *d=static_cast<Duplex*>(ctx);
            d->capture();
#if (defined(MINUTE_GATE_D) || defined(MINUTE_SHADOW)) && defined(MINUTE_RESPONSE_SCOPE)
#if defined(MINUTE_HISTORY) && defined(MINUTE_GATE_D)
            d->scope.rxUs=ScopedWorker::runtime();
#endif
            d->scope.rxStack=uxTaskGetStackHighWaterMark(nullptr);
#endif
            d->reading=false;
            vTaskDelete(nullptr);
        },"minute_rx",6144,this,8,nullptr,0)!=pdPASS){reading=false;return false;}
        return true;
    }
    void capture(){
        rxCore=xPortGetCoreID();
        fd::Capture input;
        TickType_t tick=xTaskGetTickCount();
        for(unsigned n=0;!done&&!failed;n++){
            if(fixture){
                if(n>=2*fixture)break;
                vTaskDelayUntil(&tick,pdMS_TO_TICKS(10));
                for(int i=0;i<fd::frame;i++){
                    const auto *pair=pcm+(n*fd::frame+i)*2;
                    input.tdm[i*4]=pair[1];input.tdm[i*4+2]=0;
                    input.tdm[i*4+1]=input.tdm[i*4+3]=pair[0];
                }
            }else{
                size_t bytes=0;
                if(bsp_audio_voice_read(input.tdm,sizeof(input.tdm),&bytes,100)!=ESP_OK||
                   bytes!=sizeof(input.tdm)){failed=true;break;}
                if(n<6)continue; // discard stale DMA on codec transition
            }
            if(done)break;
#ifdef MINUTE_FROZEN_DUPLEX
            if(recording)frozen.capture(input);
#endif
#ifdef MINUTE_RESPONSE_SCOPE
            if(useScope)scope.capture(input);
#endif
            if(xQueueSend(rx,&input,0)!=pdTRUE){rxLost++;continue;}
            received++;
        }
    }
    void playback(){
        txCore=xPortGetCoreID();
        fd::Output out;
        int32_t stereo[2*fd::frame];
        while(!done&&!failed){
            if(xQueueReceive(tx,&out,pdMS_TO_TICKS(20))!=pdTRUE)continue;
#ifdef MINUTE_DSP_AB
            const auto txStart=esp_timer_get_time();
#endif
            bool complete=true;
            for(int half=0;half<2;half++){
                const bool low=
#ifdef MINUTE_RESPONSE_SCOPE
                    !useScope ? (duck.load()||muted.load()) : (!out.response&&duck.load());
#else
#ifdef MINUTE_FROZEN_DUPLEX
                    !recording &&
#endif
                    (duck.load()||muted.load());
#endif
                if(!fd::render(out,epoch.load(),half,low,stereo)||
                   done||interrupt||endLive||out.epoch!=epoch){complete=false;break;}
#ifdef MINUTE_FROZEN_DUPLEX
                if(recording){
                    // Local fixture has two 3.6 s response segments after a 200 ms lead.
                    // Identify them only here, when TX actually consumes the frame.
                    const unsigned id=out.seq<=10||out.seq>370?0:out.seq<=190?1:2;
                    if(!frozen.render(id,muted,stereo)){failed=true;return;}
                    if(muted.load())complete=false;
                }
#endif
#ifdef MINUTE_RESPONSE_SCOPE
                if(useScope){
                    if(out.seq&&out.response){scope.lastSent=out.seq;scope.lastReply=out.response;}
#if defined(MINUTE_GATE_D) || defined(MINUTE_SHADOW)
                    scope.sequence=out.seq;
#endif
                    scope.playing=out.response;
                    const bool stop=out.response?scope.blocked==out.response:low;
                    if(stop){memset(stereo,0,sizeof(stereo));complete=false;}
                    if(stop!=muted.load()){
                        if(!fixture&&bsp_audio_voice_mute(stop)!=ESP_OK){failed=true;return;}
#ifdef MINUTE_GATE_D
                        if(stop&&out.response)scope.noteMute();
#endif
                        muted=stop;
                    }
                }
#endif
                if(low)complete=false;
                if(fixture)vTaskDelay(pdMS_TO_TICKS(9));
                else{
                    size_t bytes=0;
                    if(bsp_audio_voice_write(stereo,sizeof(stereo),&bytes,100)!=ESP_OK||
                       bytes!=sizeof(stereo)){failed=true;return;}
                }
            }
#ifdef MINUTE_DSP_AB
            if(!done){
                ++txBlocks;
                txPeak=std::max(txPeak,unsigned(esp_timer_get_time()-txStart));
            }
#endif
            if(complete&&!muted.load()&&out.seq&&out.epoch==epoch){
                fd::Receipt ack{out.epoch,out.seq-1};
                if(xQueueSend(receipts,&ack,0)!=pdTRUE)txLost++;
                submitted++;
            }
        }
    }
    void cut(){
        ++epoch;
#ifdef MINUTE_RESPONSE_SCOPE
        scope.replies.retire();
#endif
        duck=false;
        candidate={};
        front->residual.resetVotes();
        local={};guard={};
        tail={};selected=false;
        if(!front->near.confirming)front->near.quiet=0;
        xQueueReset(tx);
        xQueueReset(receipts);
    }
#ifdef MINUTE_ACOUSTIC_LAB
    unsigned testProfile=3,clip[3]{},sampleIndex=0;
    bool overlay=false;
    struct Sensor {
        int16_t mic[160];
        uint16_t reference[2];
        uint16_t bands[2][64];
    } sensor{};
#endif
    bool next(int16_t *mono){
        frameStart=esp_timer_get_time();
        waited=0;
#ifdef MINUTE_DSP_AB
        rxDepth=0;
#endif
        for(int i=0;i<2;i++){
            fd::Capture in;
            const int64_t before=esp_timer_get_time();
            if(xQueueReceive(rx,&in,pdMS_TO_TICKS(200))!=pdTRUE||failed)return false;
            int64_t at=esp_timer_get_time();
            waited+=unsigned(at-before);
#ifdef MINUTE_DSP_AB
            rxDepth=std::max(rxDepth,unsigned(uxQueueMessagesWaiting(rx))+1);
            if(recording&&rowCount<recordFrames){
                auto dest=recording+(rowCount*2+i)*fd::frame*2;
                for(int j=0;j<fd::frame;j++){
                    auto x=in.tdm+4*j;
                    dest[j*2]=(int(x[1])+x[3])/2;
                    dest[j*2+1]=x[0];
                }
            }
#endif
#ifdef MINUTE_ACOUSTIC_LAB
            unsigned sum=0;
            for(int j=0;j<fd::frame;j++){
                // Inject only at the two microphone inputs. Keep the hardware
                // reference and speaker feedback entirely physical.
                if(overlay&&sampleIndex>=72000){
                    const unsigned at=sampleIndex-72000;
                    if(at%129600<48000){
                        int x=pcm[(at/129600%2)*48000+at%129600];
                        for(int k:{1,3}){
                            auto &v=in.tdm[4*j+k];
                            v=std::clamp(int(v)+x,-32768,32767);
                        }
                    }
                }
                ++sampleIndex;
                sum+=std::abs(int(in.tdm[4*j]));
                for(unsigned k=0;k<3;k++)clip[k]+=std::abs(int(in.tdm[4*j+(k==0?1:k==1?3:0)]))>=32760;
                if(j%3==0)sensor.mic[80*i+j/3]=(int(in.tdm[4*j+1])+in.tdm[4*j+3])/2;
            }
            sensor.reference[i]=sum/fd::frame;
#endif
            front->spectrum.add(in.tdm,i);
            if(wireless)front->near.add(in,i);
            startup.add(in,i);
            front->residual.add(in,i);
            if(!front->feed(in,[this](auto m){
                const auto start=esp_timer_get_time();
                const bool ok=afe->feed(state,m)>0;
                afeUs+=unsigned(esp_timer_get_time()-start);
                return ok;
            }))return false;
            const auto beforeFetch=esp_timer_get_time();
            filterUs+=unsigned(beforeFetch-at);
            for(int j=0;j<4;j++){
                auto *result=afe->fetch_with_delay(state,0);
                if(!result||result->ret_value==ESP_FAIL||!result->data_size)break;
                if(result->data_size%2||!front->append(result->data,result->data_size/2))return false;
                speech=result->vad_state==VAD_SPEECH;
                fetched++;
                stalled=0;
            }
            const auto end=esp_timer_get_time();
            analysisUs+=unsigned(end-beforeFetch);
            peakUs=std::max(peakUs,unsigned(end-at));
        }
        if(++stalled>40)return false; // surface a wedged AFE instead of sending permanent silence
#ifdef MINUTE_DSP_AB
        afterFeed=esp_timer_get_time();
#endif
        front->take(mono,reserve);
#ifdef MINUTE_DSP_AB
        // Explicit fault-injection command only. Simulate a periodic
        // processed tail without changing the raw microphones or reference.
        if(tailProbe&&fixture&&rowCount+6>=fixture){
            speech=true;
            for(int j=0;j<480;j++){
                float phase=6.28318530718f*j/120;
                mono[j]=200*sinf(phase)+120*sinf(3*phase);
            }
        }
#endif
        echo=startup.check(selected);
        // Weak correlation affects only a new local attenuation decision.
        // Never erase near-end speech in the outgoing evidence stream.
        residualMatch=front->residual.check(mono,speech,front->spectrum.room.onset());
        if(wireless)front->near.select(muted.load(),duck.load(),echo,mono);
#ifdef MINUTE_DSP_AB
        afterResidual=esp_timer_get_time();
#endif
        return true;
    }
    void submit(fd::Output &out,unsigned index,const int16_t *mono){
#ifdef MINUTE_DSP_AB
        auto beforeFFT=esp_timer_get_time();
#endif
        front->spectrum.measure();
#ifdef MINUTE_DSP_AB
        auto afterFFT=esp_timer_get_time();
#endif
        // Do not lose the onset of a correction between spaced words.
        selected=out.seq!=0;
        const bool playing=tail.tick(selected);
        // Keep the learned room across cuts. Freeze both clocks for
        // playback, its tail, VAD, stale AFE data and nonquiet reference.
        auto &s=front->spectrum;
        // take() sets started=false on an empty FIFO. Frames drained
        // from a previous multi-frame fetch are still fresh samples.
        s.room.observe(s.bands[0],mono,wireless&&front->started&&!playing&&!speech&&
            !duck.load()&&!muted.load()&&!echo&&front->near.reference<=480*3);
        const bool sustained=candidate.update(speech,playing,echo||residualMatch,mono);
        const bool nearVote=front->residual.vote(playing,echo,s);
        bool low=guard.tick(wireless,local.update(s,playing,echo||startup.correlated,sustained,nearVote,
            !echo&&startup.active>=25&&startup.correlated&&!startup.dominant));
#ifdef MINUTE_DSP_AB
        if(fixture&&index<sizeof(events)){
            // Reconstruct only the former periodic vote, not a second
            // playout controller. It never affects audio or decisions.
            auto &r=front->residual;
            const bool prior=r.independent&&(!r.speaker||__builtin_popcount(r.rawHistory>>4)>=2);
            previousVotes=playing&&!echo?((previousVotes<<1)|unsigned(prior))&63u:0;
            events[index]|=128u*unsigned(prior&&__builtin_popcount(previousVotes)>=3)
                +16u*unsigned(r.blocked)+32u*unsigned(nearVote)
                +64u*unsigned(local.hold==25&&!nearVote);
        }
#endif
#ifdef MINUTE_DSP_AB
        // Capture a common unattenuated input for both replays.
        if(recording)low=false;
#endif
        // Silence queued DMA immediately. Keep RX and the classifier running.
        // Leave the codec muted for at least one DMA ring after the last vote.
#ifdef MINUTE_RESPONSE_SCOPE
        if(useScope&&scope.replies.active)low=false;
#endif
        if(low)drain=4;
        else if(drain)--drain;
#ifdef MINUTE_FROZEN_DUPLEX
        if(!recording)
#endif
#ifdef MINUTE_RESPONSE_SCOPE
        if(!useScope)
#endif
        if(!fixture&&muted!=(drain!=0)){
            if(bsp_audio_voice_mute(drain!=0)!=ESP_OK){failed=true;return;}
            muted=drain!=0;
        }
#ifdef MINUTE_ACOUSTIC_LAB
        memcpy(sensor.bands,front->spectrum.bands,sizeof(sensor.bands));
#endif
        if(fixture&&index<sizeof(events))events[index]|=unsigned(speech)+2*unsigned(low)+4*unsigned(echo);
        if(low&&!duck){if(!ducks)firstDuck=index+1;ducks++;}
        duck=low;
        out.epoch=epoch;
        if(xQueueSend(tx,&out,0)!=pdTRUE)++overflow;
        const auto end=esp_timer_get_time();
        const unsigned elapsed=unsigned(end-frameStart),service=elapsed-waited;
        servicePeak=std::max(servicePeak,service);
#ifdef MINUTE_DSP_AB
        if(rowCount%50==0){
            minInternal=std::min(minInternal,unsigned(heap_caps_get_free_size(MALLOC_CAP_INTERNAL)));
            minExternal=std::min(minExternal,unsigned(heap_caps_get_free_size(MALLOC_CAP_SPIRAM)));
        }
        if(rowCount<rowLimit)rows[rowCount++]={waited,unsigned(afterFeed-frameStart)-waited,
            unsigned(afterResidual-afterFeed),unsigned(beforeFFT-afterResidual),
            unsigned(afterFFT-beforeFFT),unsigned(end-afterFFT),service,elapsed,
            rxDepth,unsigned(uxQueueMessagesWaiting(tx))};
#endif
    }
    unsigned overflow=0;
    bool finish(){
        done=true;
        ++epoch;
        while(reading||writing)vTaskDelay(1);
#ifdef MINUTE_FROZEN_DUPLEX
        if(recording)frozen.finish();
#endif
#ifdef MINUTE_RESPONSE_SCOPE
        scope.finish();
        if(useScope&&scope.lost)failed=true;
#endif
        bool ok=!failed;
        if(opened){
            bsp_audio_voice_mute(true);
            if(bsp_audio_voice_close()!=ESP_OK)ok=false;
        }
        if(owns&&(bsp_extra_audio_session_release(BSP_EXTRA_AUDIO_OWNER_XIAOZHI)!=ESP_OK||
                 bsp_extra_audio_session_acquire(BSP_EXTRA_AUDIO_OWNER_RECORDER)!=ESP_OK))ok=false;
        for(auto q:{rx,tx,receipts})if(q)vQueueDeleteWithCaps(q);
        if(state)afe->destroy(state);
        if(front){
            message("MMA1 FDLEVEL %u %u %u\n",front->micPeak,front->refPeak,front->chunk);
            message("MMA1 FDMEM %u %u %u\n",unsigned(heap_caps_get_free_size(MALLOC_CAP_INTERNAL)),unsigned(heap_caps_get_free_size(MALLOC_CAP_SPIRAM)),unsigned(uxTaskGetStackHighWaterMark(nullptr)));
            message("MMA1 FDAFE %u %u %u\n",fetched,front->gaps,reserve);
            front->~Front();
            heap_caps_free(front);
        }
        message("MMA1 FDCPU %u %u %u\n",rxCore,txCore,xPortGetCoreID());
        message("MMA1 FDLOSS %u %u %u\n",rxLost,overflow,txLost);
        message("MMA1 COST %u %u %u\n",filterUs-afeUs,afeUs,analysisUs);
        message("MMA1 FDRUN %u %u %u\n",received,submitted,servicePeak);
#ifdef MINUTE_DSP_AB
        message("MMA1 FDHEAP %u %u %u\n",minInternal,minExternal,peakUs);
        message("MMA1 FDTX %u %u\n",txBlocks,txPeak);
        if(rows){
            const unsigned bytes=rowCount*sizeof(Row);
            const auto hash=esp_rom_crc32_le(0,reinterpret_cast<uint8_t*>(rows),bytes);
            if(!message("MMA1 FDSTAGES %u %08x\n",bytes,unsigned(hash))||!sendBytes(rows,bytes))ok=false;
            heap_caps_free(rows);
        }
#endif
        message("MMA1 FDDUCK %u %u\n",ducks,firstDuck);
        if(ok&&fixture){
            if(!message("MMA1 FDEVENTS %u\n",fixture)||!sendBytes(events,fixture))ok=false;
        }
        return ok;
    }
};

bool duplexCall(Gateway *g,unsigned fixture=0,int profile=-1,unsigned deadline=CallPolicy::limitMs){
    if((!g&&!fixture)||fixture>sizeof(Duplex::events))return false;
    if(g&&g->probe!=bool(fixture))return false;
    std::unique_ptr<Duplex> storage(new(std::nothrow) Duplex{});
    if(!storage)return false;
    auto &d=*storage;
    interrupt=endLive=false;
    d.wireless=g&&!fixture&&g->duplex;
#ifdef MINUTE_DSP_AB
    d.tailProbe=profile==2;
    d.nlp=d.tailProbe?0:profile;
    if(profile>=0)d.wireless=true;
#endif
#ifdef MINUTE_RESPONSE_SCOPE
    d.useScope=g&&g->adaptive&&g->duplex&&!g->probe;
#ifdef MINUTE_DSP_AB
    if(g&&fixture&&g->simulated)d.useScope=true;
#endif
#endif
    bool good=d.start(fixture);
    repeatAt=0;
    micTick=now();
    micSound=micVoice=0;
    micSlow=false;
    unsigned windowStart=micTick.load(),windowFrames=0;
    inLive=good&&!fixture;
    if(inLive)show(Mood::Listen);
    const unsigned start=now();
    unsigned seq=0;
    CallPolicy policy;
    bool recovering=false;
#ifdef MINUTE_GATE_D
    const unsigned trial=g?g->trialTicks:0;
    if(trial){
        deadline=trial*20+1500;
        message("MMA1 DSTART %u %u %u\n",trial,boot,now());
    }
    struct Sample {int16_t mic[160];uint16_t ref[2],flags,age,at,played,bands[2][17],level;};
    std::unique_ptr<Sample[]> sample(trial?new(std::nothrow) Sample[3]{}:nullptr);
    if(trial&&!sample)good=false;
    unsigned cuts=0,firstPower=0,firstRun=0,firstVotes=0;
#endif
    while(good&&!endLive&&now()-start<deadline){
        if(timing.frames&&!timing.longCall&&timing.count>=Timing::limit)break;
        fd::Output out{};
        int16_t mono[block];
        if(!d.next(mono)){good=false;if(g)g->reason="Audio stalled";break;}
        if(endLive)break;
        if(fixture){
            // Input consumes two channels. Compact the result behind the read cursor.
            memcpy(pcm+seq*block,mono,sizeof(mono));
        }
        if(!g){
            memcpy(out.mono,mono,sizeof(mono));
            out.seq=seq+1;
            fd::Receipt discard;
            xQueueReceive(d.receipts,&discard,0);
            d.submit(out,seq,mono);
            if(++seq==fixture)break;
            continue;
        }
#ifdef MINUTE_GATE_D
        // Model the physical end gesture at the coordinator boundary.
        if(trial&&recovering&&!strncmp(g->run,"tap-",4)){endLive=true;break;}
#endif
        bool stop=interrupt.exchange(false);
        if(recovering&&!g->repairing){
            recovering=false;
            if(g->repairError){
                g->reason=g->repairError;
                g->transient=!strcmp(g->reason,"Check Wi-Fi")||!strcmp(g->reason,"Vercel offline");
            }else gatewayState="Voice connected";
        }
#ifdef MINUTE_GATE_D
        unsigned age=0;
        bool cut=false;
#endif
        if(!recovering){
            fd::Receipt receipt;
            auto &p=g->playout;
#ifdef MINUTE_RESPONSE_SCOPE
            if(d.useScope&&!stop){
                g->speechAge=d.scope.request(g->offered);
                if(g->speechAge)d.front->near.vote();
            }else d.front->near.cancel();
#endif
            p.previous=!g->speechAge&&xQueueReceive(d.receipts,&receipt,0)==pdTRUE?
                fd::previous(receipt,d.epoch,g->offered):0;
#ifdef MINUTE_GATE_D
            if(p.previous)age=g->offered+1-p.previous;
#endif
            g->evidence=d.evidence();
#if defined(MINUTE_DSP_AB) && defined(MINUTE_RESPONSE_SCOPE)
            if(fixture&&g->simulated)g->simulateReturn();
#endif
            const auto before=p.cuts;
            uint8_t packet[961]{};
            if(g->repairError||!g->frame(stop,mono,packet)){
                d.front->near.cancel();
                d.cut();
                unsigned wait=policy.backoff(!fixture&&!timing.frames,g->transient,endLive,now()-start);
                if(!wait||!g->repair(wait)){good=false;break;}
                recovering=true;gatewayState="Reconnecting";
            }else{
                if(g->repeatPrompt){repeatAt=now();g->repeatPrompt=false;}
                if(p.cuts!=before){
#ifdef MINUTE_GATE_D
                    cut=true;cuts++;
#endif
                    d.cut();
                    if(fixture)d.events[seq]|=8;
                }
                if(packet[0]&4)break;
                out.seq=p.previous;
#ifdef MINUTE_RESPONSE_SCOPE
                if(d.useScope)out.response=d.scope.replies.tick(out.seq?packet[0]:0);
#endif
                p.previous=0;
#ifdef MINUTE_RESPONSE_SCOPE
                if(d.useScope&&out.seq&&out.response&&out.response!=d.scope.blocked)d.front->near.cancel();
#endif
                if(out.seq)memcpy(out.mono,packet+1,sizeof(out.mono));
                if(auto trace=timing.record(seq,p.cuts)){
                    trace->tick=now()-start;trace->cuts=p.cuts;
                    memcpy(trace->input,mono,sizeof(mono));
                    memcpy(trace->output,out.mono,sizeof(out.mono));
                }
            }
        }
        d.submit(out,seq++,mono);
#ifdef MINUTE_GATE_D
        if(trial){
            if(d.firstDuck==seq){
                firstPower=d.candidate.power;
                firstRun=d.candidate.run;
                firstVotes=d.candidate.votes;
            }
            auto &s=sample[(seq-1)%3];
            memcpy(s.mic,d.sensor.mic,sizeof(s.mic));
            memcpy(s.ref,d.sensor.reference,sizeof(s.ref));
            s.flags=unsigned(d.speech)+2*unsigned(d.duck.load())+4*unsigned(out.seq!=0)+8*unsigned(cut)+16*unsigned(recovering);
            s.age=age;s.at=uint16_t(now()-start);s.played=out.seq;
            for(unsigned k=0;k<2;k++)memcpy(s.bands[k],d.sensor.bands[k],sizeof(s.bands[k]));
            unsigned magnitude=0;
            for(auto v:mono)magnitude+=std::abs(int(v));
            s.level=magnitude/block;
            s.flags|=32*unsigned(d.echo)+64*unsigned(d.residualMatch)+128*unsigned(d.local.hold!=0);
            if(seq%3==0&&(!message("MMA1 DDATA %u\n",seq)||!sendBytes(sample.get(),3*sizeof(Sample)))){good=false;break;}
            if(seq>=trial)break;
        }
#endif
        if(fixture&&seq==fixture)break;
        show(out.seq?Mood::Speak:recovering?Mood::Think:Mood::Listen);
        if(out.seq)level=envelope(out.mono,block);
        else{
            const int energy=envelope(mono,block,2);
            level=energy;
            if(energy>=12){micSound=now();if(d.speech&&!d.echo)micVoice=now();}
        }
        const unsigned tick=now();
        micTick=tick;
        if(tick-windowStart>=500){
            micSlow=fd::behind(seq-windowFrames,tick-windowStart);
            windowFrames=seq;
            windowStart=tick;
        }
    }
    inLive=false;
    if(g)g->abandon=true;
    if(!d.finish())good=false;
    if(fixture&&seq!=fixture)good=false;
    if(g){
        g->joinRepair();
        if(fixture){
            wifi_ap_record_t radio{};
            const int signal=esp_wifi_sta_get_ap_info(&radio)==ESP_OK?int(radio.rssi):0;
            message("MMA1 FDRADIO %u %u %u\n",unsigned(-signal),unsigned(radio.primary),
                    unsigned(radio.phy_11n));
            message("MMA1 FDPOLL %u %u\n",unsigned(g->polls),unsigned(g->readable));
        }
#ifdef MINUTE_GATE_D
        if(trial){
            g->closing=true;
            while(!g->finished)vTaskDelay(1);
            message("MMA1 ROOMTIME %u %u %u\n",now()-start,g->playout.gaps,g->playout.lostTicks);
            message("MMA1 ROOMCLIP %u %u %u\n",d.clip[0],d.clip[1],d.clip[2]);
            message("MMA1 ROOMELF %08x\n",unsigned(esp_app_get_description()->app_elf_sha256[0])<<24|
                unsigned(esp_app_get_description()->app_elf_sha256[1])<<16|
                unsigned(esp_app_get_description()->app_elf_sha256[2])<<8|esp_app_get_description()->app_elf_sha256[3]);
            wifi_ap_record_t radio{};
            if(esp_wifi_sta_get_ap_info(&radio)==ESP_OK)
                message("MMA1 FDRADIO %u %u %u\n",unsigned(-int(radio.rssi)),unsigned(radio.primary),unsigned(radio.phy_11n));
            message("MMA1 ROOMCAUSE %u %u %u\n",firstPower,firstRun,firstVotes);
            message("MMA1 DLINK %u %u %u\n",g->maxQueue,g->maxSend,g->maxRead);
            message("MMA1 DQOS %u\n",g->qos);
            message("MMA1 DCOUNTS %u %u %u\n",seq,cuts,policy.repairs);
            message("MMA1 DRTT %u\n",g->batches);
            sendBytes(g->rtt,g->batches*2);
        }
#endif
        if(fixture)message("MMA1 FDLINK %u %u %u\n",unsigned(g->returned),g->playout.cuts,g->percentile());
        message("MMA1 LINK %u %u %u\n",g->firstFailure.load(),g->offered.load(),g->returned.load());
        message("MMA1 CLOCK %u %u %u\n",seq,now()-start,d.rxLost);
        message("MMA1 GAPS %u %u %u\n",g->playout.gaps,g->playout.lostTicks,g->playout.cuts);
    }
    return good;
}

// Clock the same authenticated check provider without the AFE, USB input,
// codec, or any possibility of selecting a production voice session.
void duplexWireCheck(){
    Gateway g;
    g.duplex=g.probe=true;
    int16_t zeros[block]={};
    uint8_t packet[961]={};
    unsigned sent=0;
    if(!g.open(false,true)){
        TickType_t at=xTaskGetTickCount();
        g.evidence=8;
        while(sent<500){
            vTaskDelayUntil(&at,pdMS_TO_TICKS(20));
            if(!g.tick(false,zeros,packet))break;
            sent++;
        }
    }
    message("MMA1 FDWIRE %u %u %u\n",sent,unsigned(g.returned),g.percentile());
}
