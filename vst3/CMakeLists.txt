cmake_minimum_required(VERSION 3.22)

project(AcnaMicrojam VERSION 0.1.0 LANGUAGES C CXX)

set(CMAKE_CXX_STANDARD 20)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_CXX_EXTENSIONS OFF)
set(CMAKE_POSITION_INDEPENDENT_CODE ON)

if(MSVC)
  add_compile_options(/utf-8 /permissive- /Zc:__cplusplus)
endif()

# Local JUCE first; fall back to FetchContent.
set(ACNA_JUCE_DIR "C:/Users/Arnold Chinaka/Documents/VST DEV/ACNA AUTOMOD/JUCE"
    CACHE PATH "Local JUCE checkout (must contain modules/)")

if(EXISTS "${ACNA_JUCE_DIR}/CMakeLists.txt")
  add_subdirectory("${ACNA_JUCE_DIR}" "${CMAKE_BINARY_DIR}/JUCE")
else()
  include(FetchContent)
  FetchContent_Declare(JUCE
    GIT_REPOSITORY https://github.com/juce-framework/JUCE.git
    GIT_TAG 8.0.6
    GIT_SHALLOW TRUE)
  set(JUCE_BUILD_EXAMPLES OFF CACHE BOOL "" FORCE)
  set(JUCE_BUILD_EXTRAS OFF CACHE BOOL "" FORCE)
  FetchContent_MakeAvailable(JUCE)
endif()

juce_add_plugin(AcnaMicrojam
  COMPANY_NAME "ACNA Audio"
  BUNDLE_ID "audio.acna.microjam"
  PLUGIN_MANUFACTURER_CODE Acna
  PLUGIN_CODE Mcjm
  PRODUCT_NAME "ACNA MICROJAM"
  DESCRIPTION "Generative micro-dub groovebox â€” native VST3"
  IS_SYNTH TRUE
  NEEDS_MIDI_INPUT TRUE
  NEEDS_MIDI_OUTPUT TRUE
  IS_MIDI_EFFECT FALSE
  EDITOR_WANTS_KEYBOARD_FOCUS TRUE
  PLUGIN_CATEGORY "Instrument"
  VST3_CATEGORIES "Instrument"
  ICON_BIG "${CMAKE_CURRENT_SOURCE_DIR}/Assets/acna-icon.png"
  ICON_SMALL "${CMAKE_CURRENT_SOURCE_DIR}/Assets/acna-icon.png"
  FORMATS VST3 Standalone
  COPY_PLUGIN_AFTER_BUILD TRUE
)

juce_generate_juce_header(AcnaMicrojam)

target_sources(AcnaMicrojam PRIVATE
  Source/PluginProcessor.cpp
  Source/PluginEditor.cpp
)

target_compile_definitions(AcnaMicrojam PUBLIC
  JUCE_WEB_BROWSER=0
  JUCE_USE_CURL=0
  JUCE_MODAL_LOOPS_PERMITTED=0
  JUCE_DISPLAY_SPLASH_SCREEN=0
  JUCE_REPORT_APP_USAGE=0
  JUCE_VST3_CAN_REPLACE_VST2=0
)

target_link_libraries(AcnaMicrojam PRIVATE
  juce::juce_audio_utils
  juce::juce_audio_processors
  juce::juce_audio_formats
  juce::juce_dsp
  juce::juce_gui_extra
)

