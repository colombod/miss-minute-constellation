# Power and restart

## Sleep and inbox delivery

Firmware 0.8.0-rc6 puts the ESP32-S3 into deep sleep after about five minutes of inactivity. Calls, setup, playback, active requests and unacknowledged deliveries can keep it awake. A check due in the next few seconds can also delay sleep.

Tap the screen to wake the badge. Wait for the face and the Wi-Fi indicator, then hold and release as usual to talk. The wake tap does not start recording. Auto mic returns to off after a deep-sleep restart. Existing sender permissions and quiet hours still apply.

In **Wi-Fi Live**, a timer wakes the badge with the screen dark. It reconnects and checks the paired inbox, aiming for one check about every 45 seconds. A complete playable item lights the display and starts playback. The badge acknowledges it after successful playback. An empty check lets the badge sleep again. Push to talk does not check the Wi-Fi inbox.

[Deep sleep disconnects Wi-Fi](https://docs.espressif.com/projects/esp-idf/en/v5.5.4/esp32s3/api-reference/system/sleep_modes.html). Reconnection, poor coverage and server delays can extend delivery time. USB can disappear during sleep. Wake the badge before using the USB tools. Switching off power stops both wake paths.

## Check a paired badge

Wait for the screen to turn off, leave it untouched through two checks, then tap once. Verify that the face returns without opening the microphone. In a separate test, queue a permitted reply after the screen turns off and check for one playback and acknowledgment. For a restart, see [using the badge](installation.md#start-and-use). Battery runtime has not been measured for this build.
