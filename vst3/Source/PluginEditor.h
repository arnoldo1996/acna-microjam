#pragma once

#include <JuceHeader.h>
#include <array>
#include <memory>
#include <vector>

#include "PluginProcessor.h"

class MicrojamLookAndFeel : public juce::LookAndFeel_V4
{
public:
    MicrojamLookAndFeel();

    /** Re-apply the Brand System palette after a mode change. */
    void refreshColours();
};

class StepButton : public juce::Component
{
public:
    StepButton(AcnaMicrojamProcessor& p, int trackIndex, int stepIndex)
        : processor(p), track(trackIndex), step(stepIndex)
    {
        setInterceptsMouseClicks(true, false);
    }

    void paint(juce::Graphics& g) override;
    void mouseDown(const juce::MouseEvent&) override;
    void refresh();

private:
    AcnaMicrojamProcessor& processor;
    int track = 0;
    int step = 0;
    bool on = false;
    bool playhead = false;
    bool dim = false;
};

class TrackRow : public juce::Component
{
public:
    TrackRow(AcnaMicrojamProcessor& p, int index);
    void paint(juce::Graphics& g) override;
    void resized() override;
    void refresh();

private:
    AcnaMicrojamProcessor& processor;
    int index = 0;
    juce::ComboBox soundBox;
    juce::TextButton muteButton { "M" };
    juce::TextButton soloButton { "S" };
    std::array<std::unique_ptr<StepButton>, AcnaMicrojamProcessor::kSteps> steps;
    std::unique_ptr<juce::AudioProcessorValueTreeState::ComboBoxAttachment> soundAttach;
};

class SongPanel : public juce::Component,
                  private juce::Timer
{
public:
    explicit SongPanel(AcnaMicrojamProcessor&);
    void paint(juce::Graphics&) override;
    void resized() override;

private:
    void timerCallback() override;
    void refreshRows();
    void syncSelections();
    void swapRows(int a, int b);

    AcnaMicrojamProcessor& processor;
    juce::TextButton addButton { "ADD SECTION" };
    juce::TextButton followButton { "FOLLOW" };
    juce::TextButton closeButton { "CLOSE" };
    std::array<juce::ComboBox, AcnaMicrojamProcessor::kSongMax> sceneBoxes;
    std::array<juce::ComboBox, AcnaMicrojamProcessor::kSongMax> barBoxes;
    std::array<std::unique_ptr<juce::TextButton>, AcnaMicrojamProcessor::kSongMax> upButtons;
    std::array<std::unique_ptr<juce::TextButton>, AcnaMicrojamProcessor::kSongMax> downButtons;
    std::array<std::unique_ptr<juce::TextButton>, AcnaMicrojamProcessor::kSongMax> removeButtons;
};

class ModPanel : public juce::Component,
                 private juce::Timer
{
public:
    explicit ModPanel(AcnaMicrojamProcessor&);
    void paint(juce::Graphics&) override;
    void resized() override;

private:
    void timerCallback() override;
    void syncControls();

    AcnaMicrojamProcessor& processor;
    juce::TextButton closeButton { "CLOSE" };
    std::array<juce::ComboBox, AcnaMicrojamProcessor::kMods> sourceBoxes;
    std::array<juce::ComboBox, AcnaMicrojamProcessor::kMods> destBoxes;
    std::array<std::unique_ptr<juce::Slider>, AcnaMicrojamProcessor::kMods> rateSliders;
    std::array<std::unique_ptr<juce::Slider>, AcnaMicrojamProcessor::kMods> depthSliders;
};

class MidPanel : public juce::Component,
                 private juce::Timer
{
public:
    explicit MidPanel(AcnaMicrojamProcessor&);
    void paint(juce::Graphics&) override;
    void resized() override;

private:
    void timerCallback() override;

    AcnaMicrojamProcessor& processor;
    juce::TextButton clockButton { "CLOCK OUT" };
    juce::TextButton closeButton { "CLOSE" };
    std::array<std::unique_ptr<juce::TextButton>, 6> learnButtons;
    std::array<std::unique_ptr<juce::TextButton>, 6> clearButtons;
};

class VisualPanel : public juce::Component,
                    private juce::Timer
{
public:
    explicit VisualPanel(AcnaMicrojamProcessor&);
    void paint(juce::Graphics&) override;
    void resized() override;

private:
    struct Particle
    {
        float x = 0.0f, y = 0.0f, vx = 0.0f, vy = 0.0f, life = 0.0f;
        int track = 0;
    };

    void timerCallback() override;

    AcnaMicrojamProcessor& processor;
    juce::TextButton closeButton { "CLOSE" };
    juce::dsp::FFT fft { 11 };
    juce::dsp::WindowingFunction<float> window { 2048, juce::dsp::WindowingFunction<float>::hann };
    std::vector<Particle> particles;
    std::array<int, AcnaMicrojamProcessor::kTracks> lastGrain {};
};

class AcnaMicrojamEditor : public juce::AudioProcessorEditor,
                           private juce::Timer
{
public:
    explicit AcnaMicrojamEditor(AcnaMicrojamProcessor&);
    ~AcnaMicrojamEditor() override;

    void paint(juce::Graphics&) override;
    void resized() override;
    bool keyPressed(const juce::KeyPress&) override;

private:
    void timerCallback() override;
    void buildTrackPanel();
    void buildFxPanel();
    void addFxControl(const juce::String& paramId, const juce::String& name,
                      int x, int y, int w, int h);
    void addTrackMix(const juce::String& paramId, const juce::String& name,
                     int x, int y, int w, int h);
    void addDirect(const juce::String& name, double min, double max, double step,
                   float initial, std::atomic<float>* target,
                   int x, int y, int w, int h, bool regenerate = false);
    void addDirectInt(const juce::String& name, int min, int max,
                      int initial, std::atomic<int>* target, bool regenerate,
                      int x, int y, int w, int h);
    void buildSceneBar();
    void buildMacros();
    void syncSceneButtons();
    void openSampleChooser();

    AcnaMicrojamProcessor& processor;
    MicrojamLookAndFeel laf;

    juce::Label titleLabel;
    juce::TextButton playButton { "PLAY" };
    juce::Label bpmLabel, masterLabel;
    juce::Slider bpmSlider, masterSlider;
    std::unique_ptr<juce::AudioProcessorValueTreeState::SliderAttachment> bpmAttach, masterAttach;

    std::vector<std::unique_ptr<TrackRow>> rows;

    juce::Component trackPanel;
    juce::Component fxPanel;
    juce::ComboBox trackSelect;
    juce::ComboBox waveBox;
    juce::ComboBox algorithmBox;
    juce::ComboBox grainSourceBox;
    juce::ComboBox sampleSourceBox;
    juce::TextButton resampleButton { "RESAMPLE 4 BARS" };
    juce::TextButton regenButton { "REGEN" };
    juce::TextButton mutateButton { "MUTATE" };
    juce::TextButton loadButton { "LOAD SAMPLE" };
    juce::Label sampleLabel;

    juce::TextButton songButton { "SONG" };
    juce::TextButton modButton { "MOD" };
    juce::TextButton midiButton { "MIDI" };
    juce::TextButton visButton { "VIS" };
    juce::TextButton inputButton { "INPUT" };
    SongPanel songPanel { processor };
    ModPanel modPanel { processor };
    MidPanel midiPanel { processor };
    VisualPanel visPanel { processor };

    std::array<std::unique_ptr<juce::TextButton>, AcnaMicrojamProcessor::kScenes> sceneButtons;
    juce::TextButton chainButton { "CHAIN" };
    juce::ComboBox sceneBarsBox;
    std::array<std::unique_ptr<juce::Slider>, 6> macroSliders;
    std::array<std::unique_ptr<juce::Label>, 6> macroLabels;

    std::vector<std::unique_ptr<juce::Slider>> trackSliders;
    std::vector<std::unique_ptr<juce::Label>> trackLabels;
    std::vector<std::unique_ptr<juce::AudioProcessorValueTreeState::SliderAttachment>> trackAttachments;

    std::vector<std::unique_ptr<juce::Slider>> fxSliders;
    std::vector<std::unique_ptr<juce::Label>> fxLabels;
    std::vector<std::unique_ptr<juce::AudioProcessorValueTreeState::SliderAttachment>> fxAttachments;

    std::unique_ptr<juce::FileChooser> chooser;
    int selectedTrack = 0;

    JUCE_DECLARE_NON_COPYABLE_WITH_LEAK_DETECTOR(AcnaMicrojamEditor)
};
