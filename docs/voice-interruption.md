# How Miss Minute hears an interruption

Suppose the badge is saying **six** and you ask “What is two plus two?” The microphones pick up your voice and the badge’s own speaker at the same time. The badge can silence that reply on its own. The gateway then uses what the microphones hear during the pause to decide whether to answer you or continue speaking.

![Two parallel audio paths and the decision after a local mute](voice-path.svg)

This describes Wi-Fi Live. The example recording below comes from 0.7.13. [System architecture](architecture.md) covers the other services. [Paced counting](paced-counting.md) explains the number vocabulary.

## Which parts do what?

| Part | Job in the call | Implementation |
| --- | --- | --- |
| Two microphones and ES7210 input codec | Capture both microphones and a synchronized electrical copy of the speaker signal. The extra channel tells the badge what it just played. | [Board wiring and shared audio clocks](../firmware/components/esp32_s3_touch_lcd_1_85B/include/bsp/esp32_s3_touch_lcd_1_85B.h) |
| ESP32-S3 | Read and write sound independently, estimate echo, decide when to mute and track which reply is playing. | [Audio tasks](../firmware/main/duplex.inc) · [Capture worker](../firmware/main/scoped_worker.inc) |
| ES8311 output codec and speaker | Play the current reply. The output task can mute at a 10 ms write boundary while capture continues. | [Codec driver](../firmware/components/esp32_s3_touch_lcd_1_85B/bsp_board.cpp) |
| CST816 touch controller and round ST77916 display | Start a conversation, show listening state and let the wearer cut speech by tapping. | [Interaction loop](../firmware/main/main.cpp) · [Face rendering](../firmware/main/face.cpp) |
| Vercel gateway | Authenticate the badge, check the budget, verify the interrupted reply and manage pending audio. | [Voice endpoint](../backend/api/voice.ts) · [Live loop](../backend/lib/live.mjs) |
| OpenAI GPT Live 1.1 | Recognize the buffered question and speak the answer. An English paced count can use the gateway’s own number bank. | [Session handling](../backend/lib/live.mjs) · [Number reader](../backend/lib/numerals.mjs) |

The paired badge needs Wi-Fi and the deployed services. A Mac is useful for building, installing and measuring. Only a delegated task needs the [private worker](constellation.md). The [hardware guide](firmware.md) includes the rest of the board and its pin map.

## 1. Separate the wearer's voice from playback

The ES7210 samples four slots at 24 kHz. Slots 1 and 3 supply the two microphones and slot 0 carries the playback reference. The ESP32 averages the two microphones and keeps the reference aligned. Two 10 ms reads make one 480-sample frame. The audio now follows two paths.

* **Speech going to the gateway.** ESP-SR uses the microphone mix and reference to cancel echo. The badge sends three compressed 20 ms frames in each batch. During ordinary listening, speech can reach the model without waiting for an interruption vote.
* **A local decision about the speaker.** A separate worker sees the synchronized microphone and reference samples. It can stop a reply even while the network is busy. The detector estimates whether another voice is present during playback. It does not identify a person.

The [residual front end](../firmware/main/residual/front.cpp) estimates how the speaker reaches the microphones with a 384-tap filter. It subtracts this predicted echo from the microphone mix delayed by eight samples. The difference is called the residual. Loud playback alone can produce a large residual, especially when the acoustic path changes.

The [frozen recurrent classifier](../firmware/main/paired-intent/detector.hpp) receives 96 features describing the microphone, reference, residual and predicted echo. It keeps 48 hidden values. Three consecutive 20 ms frames with scores of at least 0.85 make the run eligible for further checks. These 60 ms describe evidence accumulated by the classifier. They do not predict how long the listener will wait for silence.

The [temporal check](../firmware/main/turn-guard/temporal.hpp) compares the residual spectrum with the predicted echo across the current window and the run. Low similarity supports an interruption. A particularly strong residual can also qualify when it exceeds the historical background. The [acoustic history check](../firmware/main/acoustic_history.hpp) compares three recent ratios with the preceding 15 and screens for residuals that follow playback, shared pitch and isolated impulses. A veto leaves the reply eligible for a later interruption.

## 2. Mute only the reply that was playing

The gateway marks the first audio frame of a reply. The badge assigns a local reply number. Capture waits for the physical speaker reference to become active before attributing microphone samples to a new reply. This matters because the output task can select a frame before the codec plays it. A frame whose two halves belong to different replies cannot trigger a mute.

A positive decision blocks the matching reply. At each output half-frame the badge checks that number, writes silence and mutes the codec if it matches. The microphone continues to run. The reply number can survive 35 quiet frames (700 ms) so that a short gap between words cannot create a new reply. Silence earns no playback credit.

The badge distinguishes two kinds of messages over the same authenticated WebSocket.

| Message | Meaning | Consequence |
| --- | --- | --- |
| Playback receipt | Both half-writes completed, the playback generation stayed current and the output was unmuted. | The gateway can credit that frame toward the spoken word. This is evidence of a write, not proof of what someone heard. |
| Interruption vote | The local detector blocked a reply. An age from 1 to 254 identifies a recent offered frame. | The gateway checks that the frame belongs to the current reply. A duplicate or stale vote cannot cut a later reply. The vote itself never credits playback. |

See [reply ownership](../firmware/main/reply_scope.hpp), [wire decoding](../backend/lib/wire.mjs), [gateway ownership](../backend/lib/reply-scope.mjs) and the [Lean model](../contracts/WifiScope.lean).

## 3. Decide whether to replace the answer

```mermaid
sequenceDiagram
    participant B as Badge
    participant G as Gateway
    participant L as Live session
    L-->>G: Spoken reply
    G-->>B: Audio with reply boundary
    B->>G: Receipts for completed speaker writes
    B->>B: Detect overlap and mute this reply
    B->>G: Vote identifying a recent frame
    G->>G: Verify owner and hold unconfirmed audio
    B->>G: Fresh microphone frames during the mute
    alt Speech confirmed or speech detector fails
        G->>L: Retire the old session
        G->>L: Start a new session with buffered speech
        L-->>G: Recognized question and reply
        G-->>B: New reply with a fresh boundary
    else No confirmation within 40 frames
        G-->>B: Replay pending audio with its original spacing
    end
```

The gateway keeps up to 60 frames (1.2 seconds) of recent microphone audio so the start of the question can survive the mute. Only fresh audio after a valid vote can confirm the interruption. The [Silero speech gate](../backend/lib/vad.mjs) resamples the stream to 16 kHz and tests 512-sample windows. It checks for non-silent, non-tonal input and requires three consecutive high scores for a fresh onset.

The [provisional decision](../backend/lib/provisional.mjs) allows 40 audio frames, or 800 ms, for confirmation. Speech or a detector failure selects a fresh upstream Live session. The badge stays connected to the gateway. The gateway ignores old output and waits for recognition before allowing the new answer through. If the provider recognizes a factual question but sends silence, [bounded recovery](../backend/lib/live.mjs) can request a short spoken answer from the recognized text. No additional microphone upload is needed for that request.

On a normal Wi-Fi Live call, a short factual question can also get one recovery attempt if two seconds pass after routing without audible output. This shares the two-attempt limit per call. The gateway excludes routed requests, inbox replies, memory requests and recognized agent names. A late recovery loses to the original voice, a tap or another turn. If recovery fails, the badge can show “Please repeat” while listening. Gateway logs distinguish a provider audio packet, a nonquiet frame offered to the badge and a matching device write. Only the listener can confirm audible playback.

If the window expires quietly, the gateway keeps the original session. It replays the audio after the last credited frame, preserving pauses and the original word membership. A tap or a change of reply cancels an obsolete decision.

## 4. Resume at the next number

The [count tracker](../backend/lib/count-progress.mjs) associates playback receipts with voiced regions. It waits for a contiguous sequence of receipts and ignores duplicates. A substantially played word can count even if the remaining tail was quiet. Missing data inside a word can make the checkpoint uncertain. In that case the gateway can ask which number was heard last.

When the last complete word is six, the answer “four” belongs to a different turn. It does not move the count backwards. After “Resume counting where you left off”, the reader starts at seven. While a partial request could still mean something else, the gateway buffers early provider audio until it knows which voice should speak. This removed a short extra consonant heard in the [second trial](../qualification/results/microphone-2.json).

![Speaker waveforms with the two questions, answers and resume points](interruption-trace.svg)

The [final physical trial](../qualification/results/microphone-3.json) used computer-generated prompts played into the real badge microphones. Five timed windows admitted microphone audio to the provider. Local capture continued through all 4,450 frames. The speaker output contained 1–6, “four”, 7–12, “seven”, then 13–50. There were two mutes and no extra cuts. One network frame was outstanding at shutdown after playback ended.

The chart uses the recorded speaker signal. Prompt markers show when the test triggered speech. They cannot establish exact acoustic onset or a sub-300 ms response time. The [wearer test](../qualification/Acceptance.md) records a separate conversation.

## Reproduce the recording checks

Download the [0.7.13 package](https://github.com/colombod/miss-minute/releases/tag/v0.7.13) and extract `speaker-reference.wav`. From the current repository root, use Python 3.11 or newer with NumPy installed and set `WAV` to that file.

```sh
python3 -B qualification/staged/verify_reference.py qualification/results/microphone-3.json "$WAV"
python3 -B qualification/staged/plot_speaker.py "$WAV" > /tmp/miss-minute-trace.svg
cmp docs/interruption-trace.svg /tmp/miss-minute-trace.svg
```

The plotter verifies the recording digest before drawing the waveforms. The [earlier measurements](../contracts/evidence/README.md) include interactive reports, their fitted models and the checks for historical results.
