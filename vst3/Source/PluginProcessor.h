#pragma once

#include <JuceHeader.h>
#include <array>
#include <atomic>
#include <memory>

struct MicrojamVst3Extensions : juce::VST3ClientExtensions
{
    bool getPluginHasMainInput() const override { return false; }
};

class AcnaMicrojamProcessor : public juce::AudioProcessor,
                              private juce::AsyncUpdater
{
public:
    static constexpr int kTracks = 10;
    static constexpr int kSteps = 64;
    static constexpr int kVoices = 96;
    static constexpr int kScenes = 8;
    static constexpr int kAlgorithms = 9;
    static constexpr int kSongMax = 8;
    static constexpr int kMods = 4;
    static constexpr int kModDests = 13;
    static constexpr int kBanks = 4;
    static constexpr int kVizSize = 2048;
    static constexpr int kLogSize = 64;

    struct SampleData
    {
        juce::AudioBuffer<float> buffer;
        double sampleRate = 44100.0;
    };

    struct Track
    {
        std::atomic<uint64_t> stepsMask { 0 };
        std::atomic<int> length { 16 };
        std::atomic<int> algorithm { 0 };
        std::atomic<float> density { 0.3f };
        std::atomic<float> mutation { 0.05f };
        std::atomic<int> clock { 1 };
        std::atomic<int> phase { 0 };
        std::atomic<float> probability { 1.0f };
        std::atomic<int> ratchet { 1 };
        std::atomic<float> timing { 0.0f };
        std::atomic<int> sampleSource { 0 };

        std::atomic<int> wave { 2 };
        std::atomic<float> attack { 0.005f };
        std::atomic<float> decay { 0.20f };
        std::atomic<float> sustain { 0.35f };
        std::atomic<float> release { 0.25f };
        std::atomic<float> hold { 0.15f };
        std::atomic<float> cutoff { 2200.0f };
        std::atomic<float> reso { 1.5f };
        std::atomic<float> detune { 8.0f };

        std::atomic<float> grainPos { 0.5f };
        std::atomic<float> grainSize { 0.08f };
        std::atomic<float> grainDensity { 0.6f };
        std::atomic<float> grainPitch { 0.0f };
        std::atomic<float> grainReverse { 0.2f };
        std::atomic<float> grainJitter { 0.1f };
        std::atomic<float> grainSend { 0.0f };
        std::atomic<bool> grainLive { false };

        std::atomic<float> drumPitch { 0.0f };
        std::atomic<float> drumDecay { 1.0f };
        std::atomic<float> drumTone { 1.0f };
        std::atomic<float> drumNoise { 1.0f };

        std::atomic<bool> mute { false };
        std::atomic<bool> solo { false };
    };

    struct TrackSnapshot
    {
        uint64_t steps = 0;
        int length = 16;
        int algorithm = 0;
        int clock = 1;
        int phase = 0;
        int ratchet = 1;
        float timing = 0.0f;
        int sampleSource = 0;
        float density = 0.3f;
        float mutation = 0.05f;
        float probability = 1.0f;
        int wave = 2;
        float attack = 0.005f, decay = 0.2f, sustain = 0.35f, release = 0.25f, hold = 0.15f;
        float cutoff = 2200.0f, detune = 8.0f;
        float grainPos = 0.5f, grainSize = 0.08f, grainDensity = 0.6f;
        float grainPitch = 0.0f, grainReverse = 0.2f, grainJitter = 0.1f;
        float grainSend = 0.0f;
        bool grainLive = false;
        float drumPitch = 0.0f, drumDecay = 1.0f, drumTone = 1.0f, drumNoise = 1.0f;
        bool mute = false;
    };

    struct Scene
    {
        bool filled = false;
        std::array<TrackSnapshot, kTracks> tracks {};
    };

    struct ModSlot
    {
        std::atomic<int> source { 0 };
        std::atomic<int> dest { 0 };
        std::atomic<float> rate { 0.25f };
        std::atomic<float> depth { 0.0f };
    };

    struct Voice
    {
        bool active = false;
        int sound = 0;
        int track = 0;
        float vel = 1.0f;
        float gain = 1.0f;
        float pan = 0.0f;
        float sendA = 0.0f;
        float sendB = 0.0f;
        float freq = 110.0f;

        float env = 0.0f;
        int stage = 0;
        float envA = 0.005f, envD = 0.2f, envS = 0.0f, envR = 0.2f, envHold = 0.0f;
        float holdCounter = 0.0f;
        float t = 0.0f;
        float phase = 0.0f;
        float phases[4] { 0, 0, 0, 0 };
        float lp = 0.0f;
        float noisePrev = 0.0f;
        int wave = 2;
        float cutoff = 2200.0f;
        float detune = 8.0f;
        float drumPitch = 1.0f;
        float drumDecay = 1.0f;
        float drumTone = 1.0f;
        float drumNoise = 1.0f;
        int delaySamples = 0;
        float grainSend = 0.0f;
        bool grainLive = false;

        std::shared_ptr<SampleData> sample;
        double samplePos = 0.0;
        double sampleInc = 1.0;
        double grainCounter = 0.0;
        double grainLen = 0.0;
        bool reverse = false;
        bool clip = false;

        juce::Random rng;
    };

    AcnaMicrojamProcessor();
    ~AcnaMicrojamProcessor() override;

    void prepareToPlay(double sampleRate, int samplesPerBlock) override;
    void releaseResources() override;
    void processBlock(juce::AudioBuffer<float>&, juce::MidiBuffer&) override;

    juce::AudioProcessorEditor* createEditor() override;
    bool hasEditor() const override { return true; }

    const juce::String getName() const override { return "ACNA MICROJAM"; }
    bool acceptsMidi() const override { return true; }
    bool producesMidi() const override { return true; }
    double getTailLengthSeconds() const override { return 6.0; }

    juce::VST3ClientExtensions* getVST3ClientExtensions() override { return &vst3Extensions; }

    int getNumPrograms() override { return 1; }
    int getCurrentProgram() override { return 0; }
    void setCurrentProgram(int) override {}
    const juce::String getProgramName(int) override { return "Default"; }
    void changeProgramName(int, const juce::String&) override {}

    void getStateInformation(juce::MemoryBlock&) override;
    void setStateInformation(const void*, int) override;

    static juce::AudioProcessorValueTreeState::ParameterLayout createLayout();

    juce::AudioProcessorValueTreeState apvts;

    Track& track(int i) { return tracks_[static_cast<size_t>(i)]; }
    const Track& track(int i) const { return tracks_[static_cast<size_t>(i)]; }

    int currentStep() const { return currentStep_.load(); }
    bool isPlaying() const { return playing_.load(); }
    void togglePlay();
    void stopTransport();

    void toggleStep(int t, int s);
    bool getStep(int t, int s) const;

    void loadSample(const juce::File& file);
    juce::String sampleName() const;
    juce::String samplePath() const;

    float paramValue(const juce::String& id) const;

    void regenerateTrack(int index);
    void mutateTrack(int index);

    void storeScene(int index);
    void recallScene(int index);
    bool sceneFilled(int index) const;
    int sceneIndex() const { return sceneIndex_; }
    void setChainOn(int index, bool on);
    bool getChainOn(int index) const;
    void setSceneBars(int bars);
    int sceneBars() const { return sceneBars_.load(); }
    void setChainEnabled(bool on) { chainEnabled_.store(on); }
    bool chainEnabled() const { return chainEnabled_.load(); }

    void setMacro(int index, float value);
    float macroValue(int index) const;

    void setSongMode(bool on) { songMode_.store(on); songStarted_.store(false); }
    bool songMode() const { return songMode_.load(); }
    int songCount() const { return songCount_.load(); }
    int songSceneAt(int i) const;
    int songBarsAt(int i) const;
    void addSongEntry(int scene, int bars);
    void removeSongEntry(int index);
    void setSongEntry(int index, int scene, int bars);
    int songIndex() const { return songIndex_.load(); }
    int songCurrentIndex() const { return songIndex_.load(); }

    void setModSource(int index, int source);
    void setModDest(int index, int dest);
    void setModRate(int index, float hz);
    void setModDepth(int index, float depth);
    int modSource(int index) const;
    int modDest(int index) const;
    float modRate(int index) const;
    float modDepth(int index) const;
    float modValue(int index) const;

    void requestResample(int bars);
    bool isResampling() const { return captureBusy_.load(); }
    juce::String resampleName() const;

    void loadSampleToBank(const juce::File& file, int bank);
    juce::String bankName(int bank) const;
    bool bankLoaded(int bank) const;

    void setLiveInput(bool on) { liveInput_.store(on); }
    bool liveInput() const { return liveInput_.load(); }
    float inputLevel() const { return inputLevel_.load(); }

    void setMidiClockOut(bool on);
    bool midiClockOut() const { return midiClockOut_.load(); }
    int macroCC(int index) const;
    void setMacroCC(int index, int cc);
    void startMidiLearn(int index) { midiLearnMacro_.store(index); }
    int midiLearnTarget() const { return midiLearnMacro_.load(); }

    int readVisual(float* dest, int numSamples) const;
    int grainCounter(int track) const;
    juce::String logLineAgo(int index) const;
    int logTotal() const { return logWrite_.load(); }

private:
    std::array<Track, kTracks> tracks_;
    std::array<Voice, kVoices> voices_;
    std::array<Scene, kScenes> scenes_;
    std::array<std::atomic<bool>, kScenes> sceneChainOn_;
    std::array<std::atomic<float>, 6> macros_;

    std::atomic<bool> playing_ { false };
    std::atomic<int> currentStep_ { -1 };
    std::atomic<int> sceneBars_ { 8 };
    std::atomic<bool> chainEnabled_ { true };
    int sceneIndex_ = 0;
    int chainOrder_[kScenes] {};
    int chainPos_ = 0;

    std::array<std::atomic<int>, kSongMax> songScene_;
    std::array<std::atomic<int>, kSongMax> songBars_;
    std::atomic<int> songCount_ { 0 };
    std::atomic<bool> songMode_ { false };
    std::atomic<int> songIndex_ { 0 };
    int songStep_ = 0;
    std::atomic<bool> songStarted_ { false };

    std::vector<float> liveL_, liveR_;
    int liveWrite_ = 0;
    int liveDelay_ = 0;
    juce::AudioBuffer<float> inputScratch_;
    std::atomic<bool> liveInput_ { false };
    std::atomic<float> inputLevel_ { 0.0f };

    std::atomic<bool> midiClockOut_ { false };
    std::array<std::atomic<int>, 6> macroCC_;
    std::atomic<int> midiLearnMacro_ { -1 };
    bool midiWasPlaying_ = false;
    double midiClockCounter_ = 0.0;
    std::atomic<float> midiActivity_ { 0.0f };

    std::array<ModSlot, kMods> mods_;
    std::array<std::atomic<float>, kMods> modValues_;
    float modPhase_[kMods] {};
    float modHold_[kMods] {};
    float modWalk_[kMods] {};
    juce::Random modRng_;

    juce::AudioBuffer<float> captureBuffer_;
    std::atomic<bool> captureActive_ { false };
    std::atomic<bool> captureBusy_ { false };
    int capturePos_ = 0;
    int captureBars_ = 4;

    double sampleRate_ = 44100.0;
    double stepSamples_ = 11025.0;
    double stepCounter_ = 0.0;
    int globalStep_ = 0;
    int stealIndex_ = 0;

    std::vector<float> delayL_, delayR_;
    int delayWrite_ = 0;
    float masterFilterZ_ = 0.0f;
    float masterFilter2Z_ = 0.0f;
    juce::Reverb reverb_;
    juce::AudioBuffer<float> dryBuf_, revBuf_;

    std::vector<float> tapeL_, tapeR_, springL_, springR_;
    int tapeWrite_ = 0, springWrite_ = 0;
    int tapeSize_ = 0, springSize_ = 0;
    float tapePhase_ = 0.0f, springPhase_ = 0.0f;
    float tapeLpL_ = 0.0f, tapeLpR_ = 0.0f;
    float springLpL_ = 0.0f, springLpR_ = 0.0f;

    std::array<std::atomic<float>, kVizSize> vizBuffer_ {};
    std::atomic<int> vizWrite_ { 0 };
    std::array<std::atomic<int>, kTracks> grainCounters_;
    std::array<juce::String, kLogSize> logLines_;
    std::atomic<int> logWrite_ { 0 };
    mutable juce::SpinLock logLock_;

    mutable juce::SpinLock sampleLock_;
    std::array<std::shared_ptr<SampleData>, kBanks> sampleBanks_;
    std::array<juce::String, kBanks> bankNames_;
    std::array<juce::String, kBanks> bankPaths_;
    juce::Random rng_;
    MicrojamVst3Extensions vst3Extensions;

    void scheduleStep(int globalStep);
    void triggerVoice(int trackIndex, int sound, float freq, float vel,
                      float gain, float pan, float sendA, float sendB, int delaySamples);
    float renderVoice(Voice& v);
    void resetVoices();
    std::shared_ptr<SampleData> getSample() const;

    void generateTrack(int index);
    void evolveTrack(int index);
    void advanceChain();
    void applySongEntry(int index);
    float readLiveSample(double position) const;
    void updateModulation(double blockSeconds);
    float modulationFor(int dest) const;
    void finalizeCapture();
    void handleAsyncUpdate() override;
    void addLog(const juce::String& line);
    std::shared_ptr<SampleData> getSampleForTrack(int trackIndex) const;
    TrackSnapshot captureTrack(int index) const;
    void applySnapshot(int index, const TrackSnapshot& snap);

    JUCE_DECLARE_NON_COPYABLE_WITH_LEAK_DETECTOR(AcnaMicrojamProcessor)
};
