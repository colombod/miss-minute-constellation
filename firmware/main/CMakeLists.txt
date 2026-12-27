idf_component_register(SRCS "main.cpp" "face.cpp" "network.cpp" INCLUDE_DIRS "."
    REQUIRES esp32_s3_touch_lcd_1_85B bsp_extra
    PRIV_REQUIRES esp_driver_gpio esp-sr esp_app_format esp_timer esp_driver_usb_serial_jtag esp_hw_support esp_http_client esp_http_server esp_wifi esp_netif nvs_flash mbedtls esp-tls lwip tcp_transport)

# Pack the vendor VAD model into the application. No external model partition.
idf_component_get_property(sr_dir espressif__esp-sr COMPONENT_DIR)
set(vad_file "${CMAKE_CURRENT_BINARY_DIR}/minute_vad.bin")
set(vad_dir "${sr_dir}/model/vadnet_model")
add_custom_command(OUTPUT "${vad_file}"
    COMMAND "${PYTHON}" "${sr_dir}/model/pack_model.py" -m "${vad_dir}" -o "${vad_file}"
    DEPENDS "${sr_dir}/model/pack_model.py" "${vad_dir}/vadnet1_medium/vadn1_data"
            "${vad_dir}/vadnet1_medium/vadn1_index" "${vad_dir}/vadnet1_medium/_MODEL_INFO_"
    VERBATIM)
target_add_binary_data(${COMPONENT_LIB} "${vad_file}" BINARY)

# Local-only lab. Disabled in every regular build, including after a lab build.
if("$ENV{MINUTE_ACOUSTIC_LAB}" STREQUAL "1")
    target_compile_definitions(${COMPONENT_LIB} PRIVATE MINUTE_ACOUSTIC_LAB=1)
endif()
if("$ENV{MINUTE_GATE_D}" STREQUAL "1")
    if(NOT CMAKE_BINARY_DIR MATCHES "/build-gate-d$")
        message(FATAL_ERROR "Gate D requires its own build directory")
    endif()
    target_compile_definitions(${COMPONENT_LIB} PRIVATE MINUTE_GATE_D=1 MINUTE_ACOUSTIC_LAB=1)
    target_include_directories(${COMPONENT_LIB} PRIVATE "${CMAKE_BINARY_DIR}")
endif()
if("$ENV{MINUTE_DSP_AB}" STREQUAL "1")
    if(NOT CMAKE_BINARY_DIR MATCHES "/build-dsp-ab$")
        message(FATAL_ERROR "DSP comparison requires its own build directory")
    endif()
    target_compile_definitions(${COMPONENT_LIB} PRIVATE MINUTE_DSP_AB=1)
endif()

# Isolated full-duplex measurement. Sources and sealed weights are staged
# by experiments/duplex-frozen/build.py, never linked into the release app.
if("$ENV{MINUTE_FROZEN_DUPLEX}" STREQUAL "1")
    if(NOT "$ENV{MINUTE_DSP_AB}" STREQUAL "1")
        message(FATAL_ERROR "Frozen duplex requires local DSP capture")
    endif()
    target_sources(${COMPONENT_LIB} PRIVATE turn-guard/stream.cpp)
    target_include_directories(${COMPONENT_LIB} PRIVATE paired-intent)
    target_compile_definitions(${COMPONENT_LIB} PRIVATE MINUTE_FROZEN_DUPLEX=1)
    set_source_files_properties(turn-guard/stream.cpp PROPERTIES COMPILE_OPTIONS "-O2;-ffp-contract=off" COMPILE_DEFINITIONS GUARD_TARGET)
endif()

# Use only the digest-verified source tree staged by scripts/build_scoped.py.
if("$ENV{MINUTE_RESPONSE_SCOPE}" STREQUAL "1")
    if("$ENV{MINUTE_FROZEN_DUPLEX}" STREQUAL "1")
        message(FATAL_ERROR "Only one classifier owner is permitted")
    endif()
    target_sources(${COMPONENT_LIB} PRIVATE turn-guard/stream.cpp)
    target_include_directories(${COMPONENT_LIB} PRIVATE paired-intent)
    target_compile_definitions(${COMPONENT_LIB} PRIVATE MINUTE_RESPONSE_SCOPE=1)
    set_source_files_properties(turn-guard/stream.cpp PROPERTIES COMPILE_OPTIONS "-O2;-ffp-contract=off" COMPILE_DEFINITIONS GUARD_TARGET)
endif()

if("$ENV{MINUTE_AUTO_LIVE}" STREQUAL "1")
    target_compile_definitions(${COMPONENT_LIB} PRIVATE MINUTE_AUTO_LIVE=1)
endif()
target_compile_definitions(${COMPONENT_LIB} PRIVATE MINUTE_HISTORY=1)
