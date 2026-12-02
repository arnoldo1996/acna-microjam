#include "PluginProcessor.h"
#include "PluginEditor.h"

namespace
{
constexpr float kPi = juce::MathConstants<float>::pi;

const juce::StringArray& soundNames()
{
    static const juce::StringArray names {
        "KICK", "SUB", "HAT", "SHAKER", "RIM", "SNARE", "BASS", "STAB",
        "PAD", "BLIP", "SYNTH", "GRAIN", "SAMPLE", "TEXTURE", "CLICK"
    };
    return names;
}

const juce::StringArray& algorithmNames()
{
    static const juce::StringArray names {
        "EUCLID", "STOCHASTIC", "MARKOV", "WAVE", "SPARSE",
        "DRIFT", "TURING", "CA", "POISSON"
    };
    return names;
}

const int kDefaultSounds[10] = { 0, 1, 2, 3, 4, 6, 7, 8, 11, 13 };
const float kDefaultGain[10] = { 0.95f, 0.80f, 0.50f, 0.40f, 0.55f, 0.80f, 0.62f, 0.50f, 0.72f, 0.45f };
const float kDefaultSendA[10] = { 0.03f, 0.02f, 0.14f, 0.20f, 0.32f, 0.05f, 0.46f, 0.20f, 0.50f, 0.28f };
const float kDefaultSendB[10] = { 0.03f, 0.06f, 0.10f, 0.14f, 0.20f, 0.08f, 0.34f, 0.55f, 0.48f, 0.52f };
const int kDefaultLength[10] = { 16, 16, 16, 12, 16, 16, 24, 32, 16, 32 };
const int kDefaultAlgorithm[10] = { 0, 2, 1, 0, 4, 2, 4, 3, 1, 5 };
const float kDefaultDensity[10] = { 0.26f, 0.16f, 0.46f, 0.42f, 0.14f, 0.20f, 0.16f, 0.11f, 0.30f, 0.09f };
const float kDefaultMutation[10] = { 0.05f, 0.04f, 0.10f, 0.12f, 0.08f, 0.07f, 0.06f, 0.05f, 0.15f, 0.05f };

inline void setBit(uint64_t& mask, int index)
{
    if (index >= 0 && index < 64)
        mask |= (uint64_t(1) << index);
}

inline bool getBit(uint64_t mask, int index)
{
    return index >= 0 && index < 64 && ((mask >> index) & 1ull) != 0;
}

static inline float waveAt(juce::Random& rng, int type, float p)
{
    switch (type)
    {
        case 0: return std::sin(2.0f * kPi * p);
        case 1: return 1.0f - 4.0f * std::abs(p - 0.5f);
        case 2: return 2.0f * p - 1.0f;
        case 3: return p < 0.5f ? 1.0f : -1.0f;
        default: return rng.nextFloat() * 2.0f - 1.0f;
    }
}
}

AcnaMicrojamProcessor::AcnaMicrojamProcessor()
    : AudioProcessor(BusesProperties()
          .withInput("Input", juce::AudioChannelSet::stereo(), true)
          .withOutput("Output", juce::AudioChannelSet::stereo(), true)),
      apvts(*this, nullptr, "PARAMS", createLayout())
{
    for (int i = 0; i < kTracks; ++i)
    {
        auto& tr = tracks_[static_cast<size_t>(i)];
        tr.length.store(kDefaultLength[i]);
        tr.algorithm.store(kDefaultAlgorithm[i]);
        tr.density.store(kDefaultDensity[i]);
        tr.mutation.store(kDefaultMutation[i]);
        tr.clock.store(1);
        tr.phase.store(0);
        tr.probability.store(1.0f);
        tr.ratchet.store(1);
        generateTrack(i);
    }

    tracks_[7].attack.store(0.45f);
    tracks_[7].decay.store(0.60f);
    tracks_[7].sustain.store(0.65f);
    tracks_[7].hold.store(0.55f);
    tracks_[7].release.store(1.1f);
    tracks_[7].cutoff.store(1800.0f);

    for (int i = 0; i < kScenes; ++i)
    {
        sceneChainOn_[static_cast<size_t>(i)].store(true);
        chainOrder_[i] = i;
        scenes_[static_cast<size_t>(i)].filled = false;
    }
    for (int i = 0; i < 6; ++i)
    {
        macros_[static_cast<size_t>(i)].store(0.0f);
        macroCC_[static_cast<size_t>(i)].store(-1);
    }
    macros_[3].store(0.35f); // tide

    for (int i = 0; i < kBanks; ++i)
    {
        sampleBanks_[static_cast<size_t>(i)].reset();
        bankNames_[static_cast<size_t>(i)].clear();
        bankPaths_[static_cast<size_t>(i)].clear();
    }

    for (int i = 0; i < kTracks; ++i)
        grainCounters_[static_cast<size_t>(i)].store(0);

    for (int i = 0; i < kMods; ++i)
    {
        auto& m = mods_[static_cast<size_t>(i)];
        m.source.store(i % 5);
        m.dest.store(0);
        m.rate.store(0.08f + 0.11f * static_cast<float>(i));
        m.depth.store(0.0f);
        modPhase_[i] = static_cast<float>(i) * 0.19f;
        modHold_[i] = 0.0f;
        modWalk_[i] = 0.0f;
        modValues_[static_cast<size_t>(i)].store(0.0f);
    }

    modRng_.setSeed(juce::Time::currentTimeMillis() ^ 0x5bf03635);
    for (int i = 0; i < kMods; ++i)
    {
        modHold_[i] = modRng_.nextFloat() * 2.0f - 1.0f;
        modWalk_[i] = (modRng_.nextFloat() * 2.0f - 1.0f) * 0.3f;
    }
    rng_.setSeed(juce::Time::currentTimeMillis());
    addLog("BOOT · native engine ready");
}

AcnaMicrojamProcessor::~AcnaMicrojamProcessor() = default;

juce::AudioProcessorValueTreeState::ParameterLayout AcnaMicrojamProcessor::createLayout()
{
    std::vector<std::unique_ptr<juce::RangedAudioParameter>> params;

    auto addFloat = [&params](const juce::String& id, const juce::String& name,
                              float min, float max, float def, float step = 0.01f)
    {
        params.push_back(std::make_unique<juce::AudioParameterFloat>(
            juce::ParameterID { id, 1 }, name,
            juce::NormalisableRange<float>(min, max, step), def));
    };

    addFloat("bpm", "BPM", 60.0f, 180.0f, 118.0f, 1.0f);
    addFloat("master", "Master", 0.0f, 1.0f, 0.80f);
    addFloat("delayMix", "Delay Mix", 0.0f, 1.0f, 0.35f);
    addFloat("delayFeedback", "Delay Feedback", 0.0f, 0.90f, 0.40f);
    addFloat("delayTime", "Delay Time", 0.05f, 1.00f, 0.28f);
    addFloat("reverbMix", "Reverb Mix", 0.0f, 1.0f, 0.32f);
    addFloat("reverbSize", "Reverb Size", 0.0f, 1.0f, 0.60f);
    addFloat("filter", "Filter", 200.0f, 18000.0f, 12000.0f, 10.0f);
    addFloat("drive", "Drive", 0.0f, 1.0f, 0.15f);
    addFloat("tape", "Tape", 0.0f, 1.0f, 0.0f);
    addFloat("spring", "Spring", 0.0f, 1.0f, 0.0f);

    for (int i = 0; i < kTracks; ++i)
    {
        const juce::String p = "t" + juce::String(i);
        addFloat(p + "_gain", "Track " + juce::String(i + 1) + " Gain", 0.0f, 1.0f, kDefaultGain[i]);
        addFloat(p + "_pan", "Track " + juce::String(i + 1) + " Pan", -1.0f, 1.0f, 0.0f);
        addFloat(p + "_sendA", "Track " + juce::String(i + 1) + " Delay Send", 0.0f, 1.0f, kDefaultSendA[i]);
        addFloat(p + "_sendB", "Track " + juce::String(i + 1) + " Reverb Send", 0.0f, 1.0f, kDefaultSendB[i]);

        params.push_back(std::make_unique<juce::AudioParameterChoice>(
            juce::ParameterID { p + "_sound", 1 },
            "Track " + juce::String(i + 1) + " Sound",
            soundNames(), kDefaultSounds[i]));
    }

    return { params.begin(), params.end() };
}

void AcnaMicrojamProcessor::prepareToPlay(double newSampleRate, int samplesPerBlock)
{
    sampleRate_ = newSampleRate;
    const int delaySize = static_cast<int>(newSampleRate * 2.05) + 2;
    delayL_.assign(static_cast<size_t>(delaySize), 0.0f);
    delayR_.assign(static_cast<size_t>(delaySize), 0.0f);
    delayWrite_ = 0;

    const int liveSize = static_cast<int>(newSampleRate * 2.0) + 4;
    liveL_.assign(static_cast<size_t>(liveSize), 0.0f);
    liveR_.assign(static_cast<size_t>(liveSize), 0.0f);
    liveWrite_ = 0;
    liveDelay_ = juce::jlimit(1, liveSize - 2, static_cast<int>(newSampleRate * 0.12));

    inputScratch_.setSize(2, juce::jmax(64, samplesPerBlock), false, true, false);
    inputScratch_.clear();
    inputLevel_.store(0.0f);

    tapeSize_ = juce::jmax(64, static_cast<int>(newSampleRate * 0.12));
    springSize_ = juce::jmax(64, static_cast<int>(newSampleRate * 0.15));
    tapeL_.assign(static_cast<size_t>(tapeSize_), 0.0f);
    tapeR_.assign(static_cast<size_t>(tapeSize_), 0.0f);
    springL_.assign(static_cast<size_t>(springSize_), 0.0f);
    springR_.assign(static_cast<size_t>(springSize_), 0.0f);
    tapeWrite_ = springWrite_ = 0;
    tapePhase_ = springPhase_ = 0.0f;
    tapeLpL_ = tapeLpR_ = springLpL_ = springLpR_ = 0.0f;

    for (auto& v : vizBuffer_) v.store(0.0f);
    vizWrite_.store(0);
    midiClockCounter_ = 0.0;
    midiWasPlaying_ = false;
    masterFilterZ_ = masterFilter2Z_ = 0.0f;
    reverb_.setSampleRate(newSampleRate);
    juce::Reverb::Parameters rp;
    rp.roomSize = 0.6f;
    rp.damping = 0.55f;
    rp.wetLevel = 1.0f;
    rp.dryLevel = 0.0f;
    rp.width = 1.0f;
    reverb_.setParameters(rp);
    resetVoices();
    stepCounter_ = 0.0;
    globalStep_ = 0;
}

void AcnaMicrojamProcessor::releaseResources()
{
    resetVoices();
    delayL_.clear();
    delayR_.clear();
    liveL_.clear();
    liveR_.clear();
    tapeL_.clear();
    tapeR_.clear();
    springL_.clear();
    springR_.clear();
}

void AcnaMicrojamProcessor::resetVoices()
{
    for (auto& v : voices_)
        v.active = false;
}

void AcnaMicrojamProcessor::togglePlay()
{
    if (playing_.load())
    {
        stopTransport();
    }
    else
    {
        resetVoices();
        globalStep_ = 0;
        stepCounter_ = 0.0;
        songStarted_ = false;
        currentStep_.store(0);
        playing_.store(true);
        addLog("TRANSPORT · start");
    }
}

void AcnaMicrojamProcessor::stopTransport()
{
    playing_.store(false);
    currentStep_.store(-1);
    stepCounter_ = 0.0;
    globalStep_ = 0;
    songStarted_ = false;
    resetVoices();
    addLog("TRANSPORT · stop");
}

float AcnaMicrojamProcessor::paramValue(const juce::String& id) const
{
    if (auto* p = apvts.getRawParameterValue(id))
        return p->load();
    return 0.0f;
}

void AcnaMicrojamProcessor::toggleStep(int t, int s)
{
    if (t < 0 || t >= kTracks || s < 0 || s >= kSteps) return;
    auto& tr = tracks_[static_cast<size_t>(t)];
    uint64_t mask = tr.stepsMask.load();
    mask ^= (uint64_t(1) << s);
    tr.stepsMask.store(mask);
}

bool AcnaMicrojamProcessor::getStep(int t, int s) const
{
    if (t < 0 || t >= kTracks || s < 0 || s >= kSteps) return false;
    return getBit(tracks_[static_cast<size_t>(t)].stepsMask.load(), s);
}

void AcnaMicrojamProcessor::regenerateTrack(int index)
{
    generateTrack(index);
}

void AcnaMicrojamProcessor::generateTrack(int index)
{
    auto& tr = tracks_[static_cast<size_t>(index)];
    const int len = juce::jlimit(1, 64, tr.length.load());
    const float density = juce::jlimit(0.02f, 0.95f, tr.density.load());
    const int algo = juce::jlimit(0, kAlgorithms - 1, tr.algorithm.load());

    juce::Random rng(juce::Time::currentTimeMillis() + index * 7919 + static_cast<int>(density * 1000.0f));
    uint64_t mask = 0;

    auto put = [&](int i) { setBit(mask, i); };

    switch (algo)
    {
        case 0: // euclid
        {
            const int pulses = juce::jlimit(1, len, static_cast<int>(std::round(density * len)));
            int bucket = 0;
            for (int i = 0; i < len; ++i)
            {
                bucket += pulses;
                if (bucket >= len) { bucket -= len; put(i); }
            }
            break;
        }
        case 1: // stochastic
        {
            for (int i = 0; i < len; ++i)
            {
                const float weight = (i % 4 == 0) ? 1.4f : (i % 2 == 0 ? 1.0f : 0.72f);
                if (rng.nextFloat() < density * weight) put(i);
            }
            if (rng.nextFloat() < 0.7f) put(0);
            break;
        }
        case 2: // markov
        {
            bool busy = rng.nextFloat() < density;
            for (int i = 0; i < len; ++i)
            {
                if (busy)
                {
                    put(i);
                    busy = rng.nextFloat() < 0.25f + density * 0.55f;
                }
                else
                {
                    busy = rng.nextFloat() < density * 0.62f;
                    if (busy) put(i);
                }
            }
            break;
        }
        case 3: // wave
        {
            const int cycles = 1 + static_cast<int>(rng.nextFloat() * 3.0f);
            const float phase = rng.nextFloat() * 2.0f * kPi;
            for (int i = 0; i < len; ++i)
            {
                const float wave = 0.5f + 0.5f * std::sin(phase + (i / static_cast<float>(len)) * 2.0f * kPi * cycles);
                if (wave > 1.0f - density && rng.nextFloat() < 0.85f) put(i);
            }
            break;
        }
        case 4: // sparse
        {
            const int pulses = juce::jlimit(1, len, static_cast<int>(std::round(density * len * 0.7f)));
            uint64_t base = 0;
            int bucket = 0;
            for (int i = 0; i < len; ++i)
            {
                bucket += pulses;
                if (bucket >= len) { bucket -= len; setBit(base, i); }
            }
            for (int i = 0; i < len; ++i)
            {
                if (!getBit(base, i)) continue;
                if (rng.nextFloat() < 0.25f) continue;
                put(i);
                if (rng.nextFloat() < 0.12f) put((i + 1) % len);
            }
            break;
        }
        case 5: // drift
        {
            const int pulses = juce::jlimit(1, len, static_cast<int>(std::round(density * len)));
            uint64_t base = 0;
            int bucket = 0;
            for (int i = 0; i < len; ++i)
            {
                bucket += pulses;
                if (bucket >= len) { bucket -= len; setBit(base, i); }
            }
            for (int i = 0; i < len; ++i)
            {
                if (!getBit(base, i)) continue;
                const int target = (rng.nextFloat() < 0.22f) ? (i + 1 + static_cast<int>(rng.nextFloat() * 3.0f)) % len : i;
                put(target);
            }
            break;
        }
        case 6: // turing
        {
            for (int i = 0; i < len; ++i)
                if (rng.nextFloat() < density) put(i);
            if (rng.nextFloat() < 0.6f) put(0);
            break;
        }
        case 7: // cellular automaton seed
        {
            for (int i = 0; i < len; ++i)
                if (rng.nextFloat() < density) put(i);
            break;
        }
        case 8: // poisson
        {
            int gap = 0;
            for (int i = 0; i < len; ++i)
            {
                if (gap > 0) { --gap; continue; }
                if (rng.nextFloat() < density)
                {
                    put(i);
                    gap = 1;
                }
            }
            break;
        }
        default: break;
    }

    if (mask == 0 && density > 0.0f) mask |= 1ull;
    tr.stepsMask.store(mask);
}

void AcnaMicrojamProcessor::mutateTrack(int index)
{
    auto& tr = tracks_[static_cast<size_t>(index)];
    const int len = juce::jlimit(1, 64, tr.length.load());
    uint64_t mask = tr.stepsMask.load();
    const int edits = juce::jmax(1, static_cast<int>(std::round(tr.mutation.load() * 10.0f)));
    juce::Random rng(juce::Time::currentTimeMillis() + index * 131);
    for (int e = 0; e < edits; ++e)
    {
        const int i = rng.nextInt(len);
        mask ^= (uint64_t(1) << i);
    }
    tr.stepsMask.store(mask);
}

void AcnaMicrojamProcessor::evolveTrack(int index)
{
    auto& tr = tracks_[static_cast<size_t>(index)];
    const int algo = tr.algorithm.load();
    const int len = juce::jlimit(1, 64, tr.length.load());

    if (algo == 6) // turing
    {
        uint64_t mask = tr.stepsMask.load();
        const uint64_t rotated = ((mask << 1) | (mask >> 63));
        mask = rotated;
        const int flips = juce::jmax(1, static_cast<int>(std::round(tr.mutation.load() * len)));
        for (int i = 0; i < flips; ++i)
            mask ^= (uint64_t(1) << rng_.nextInt(len));
        tr.stepsMask.store(mask);
    }
    else if (algo == 7) // cellular automaton (rule 30)
    {
        uint64_t mask = tr.stepsMask.load();
        uint64_t next = 0;
        for (int i = 0; i < len; ++i)
        {
            const int l = getBit(mask, (i - 1 + len) % len) ? 1 : 0;
            const int c = getBit(mask, i) ? 1 : 0;
            const int r = getBit(mask, (i + 1) % len) ? 1 : 0;
            const int idx = l * 4 + c * 2 + r;
            const int bit = (30 >> idx) & 1;
            if (bit) setBit(next, i);
        }
        if (next == 0) next = 1ull;
        tr.stepsMask.store(next);
    }
    else if (algo == 8) // poisson regenerates
    {
        generateTrack(index);
    }
    else
    {
        if (rng_.nextFloat() < juce::jlimit(0.0f, 1.0f, tr.mutation.load() + modulationFor(12) * 0.3f))
            mutateTrack(index);
    }
}

void AcnaMicrojamProcessor::scheduleStep(int g)
{
    bool anySolo = false;
    for (int i = 0; i < kTracks; ++i)
        if (tracks_[static_cast<size_t>(i)].solo.load()) { anySolo = true; break; }

    static const int degrees[6] = { 0, 3, 5, 7, 10, 12 };
    const float bloom = macros_[5].load();
    const float erode = macros_[4].load();
    const float scatter = macros_[2].load();
    const float modProb = modulationFor(0);
    const float modDens = modulationFor(4);
    const float modTiming = modulationFor(5);
    const float modPan = modulationFor(6);
    const float modSendA = modulationFor(7);
    const float modSendB = modulationFor(8);

    for (int i = 0; i < kTracks; ++i)
    {
        auto& tr = tracks_[static_cast<size_t>(i)];
        const int clock = juce::jlimit(1, 8, tr.clock.load());
        const int phaseStep = g + tr.phase.load();
        if (phaseStep % clock != 0) continue;
        const int laneStep = phaseStep / clock;
        const int len = juce::jlimit(1, 64, tr.length.load());
        const int pos = ((laneStep % len) + len) % len;

        if (!tr.mute.load() && (!anySolo || tr.solo.load()) && getBit(tr.stepsMask.load(), pos))
        {
            float prob = tr.probability.load() + bloom * 0.15f - erode * 0.25f + modProb;
            prob = juce::jlimit(0.0f, 1.0f, prob);
            if (rng_.nextFloat() <= prob)
            {
                const juce::String p = "t" + juce::String(i);
                const int sound = static_cast<int>(paramValue(p + "_sound"));
                const float gain = paramValue(p + "_gain");
                const float pan = juce::jlimit(-1.0f, 1.0f, paramValue(p + "_pan") + modPan * 0.5f);
                const float sendA = juce::jlimit(0.0f, 1.0f, paramValue(p + "_sendA") + modSendA * 0.5f);
                const float sendB = juce::jlimit(0.0f, 1.0f, paramValue(p + "_sendB") + modSendB * 0.5f);

                const int degree = degrees[(pos + i * 2) % 6];
                const float freq = 110.0f * std::pow(2.0f, degree / 12.0f);

                const float timing = juce::jlimit(0.0f, 0.95f, tr.timing.load() + modTiming * 0.5f);
                const int timingDelay = static_cast<int>(timing * stepSamples_);

                const int ratchet = juce::jlimit(1, 4, tr.ratchet.load());
                for (int r = 0; r < ratchet; ++r)
                {
                    const int delay = timingDelay + static_cast<int>((r * stepSamples_) / ratchet);
                    if (sound == 11)
                    {
                        const int n = juce::jlimit(1, 12, static_cast<int>(std::round(
                            tr.grainDensity.load() * 5.0f * (1.0f + scatter * 1.5f)
                            * (1.0f + modDens * 1.5f))));
                        for (int k = 0; k < n; ++k)
                            triggerVoice(i, sound, freq, 0.85f, gain, pan, sendA, sendB, delay);
                    }
                    else
                    {
                        triggerVoice(i, sound, freq, 1.0f, gain, pan, sendA, sendB, delay);
                    }
                }
            }
        }

        if ((laneStep + 1) % len == 0)
            evolveTrack(i);
    }
}

void AcnaMicrojamProcessor::triggerVoice(int trackIndex, int sound, float freq, float vel,
                                         float gain, float pan, float sendA, float sendB,
                                         int delaySamples)
{
    int index = -1;
    for (int i = 0; i < kVoices; ++i)
        if (!voices_[static_cast<size_t>(i)].active) { index = i; break; }
    if (index < 0) { index = stealIndex_; stealIndex_ = (stealIndex_ + 1) % kVoices; }

    auto& tr = tracks_[static_cast<size_t>(trackIndex)];
    auto& v = voices_[static_cast<size_t>(index)];
    v = Voice {};
    v.active = true;
    if (sound == 11)
        grainCounters_[static_cast<size_t>(juce::jlimit(0, kTracks - 1, trackIndex))].fetch_add(1);
    v.sound = sound;
    v.track = trackIndex;
    v.freq = freq;
    v.vel = vel;
    v.gain = gain;
    v.pan = pan;
    v.sendA = sendA;
    v.sendB = sendB;
    v.wave = tr.wave.load();
    v.cutoff = tr.cutoff.load();
    v.detune = tr.detune.load();
    v.drumPitch = std::pow(2.0f, tr.drumPitch.load() / 12.0f);
    v.drumDecay = juce::jlimit(0.15f, 4.0f, tr.drumDecay.load());
    v.drumTone = juce::jlimit(0.2f, 3.0f, tr.drumTone.load());
    v.drumNoise = juce::jlimit(0.0f, 1.0f, tr.drumNoise.load());
    v.grainSend = juce::jlimit(0.0f, 1.0f, tr.grainSend.load());
    v.grainLive = (sound == 11 && tr.grainLive.load());
    v.delaySamples = juce::jmax(0, delaySamples);
    v.rng.setSeed(juce::Random::getSystemRandom().nextInt());

    switch (sound)
    {
        case 0: v.envA = 0.001f; v.envD = 0.38f * v.drumDecay; v.envS = 0.0f; v.envR = 0.02f; v.envHold = 0.0f; break;
        case 1: v.envA = 0.010f; v.envD = 0.60f; v.envS = 0.30f; v.envR = 0.20f; v.envHold = 0.05f; break;
        case 2: v.envA = 0.001f; v.envD = 0.09f * v.drumDecay; v.envS = 0.0f; v.envR = 0.02f; v.envHold = 0.0f; break;
        case 3: v.envA = 0.002f; v.envD = 0.16f * v.drumDecay; v.envS = 0.0f; v.envR = 0.02f; v.envHold = 0.0f; break;
        case 4: v.envA = 0.001f; v.envD = 0.09f * v.drumDecay; v.envS = 0.0f; v.envR = 0.02f; v.envHold = 0.0f; break;
        case 5: v.envA = 0.001f; v.envD = 0.18f * v.drumDecay; v.envS = 0.0f; v.envR = 0.02f; v.envHold = 0.0f; break;
        case 6: v.envA = 0.005f; v.envD = 0.34f; v.envS = 0.24f; v.envR = 0.20f; v.envHold = 0.08f; break;
        case 7: v.envA = 0.005f; v.envD = 0.38f; v.envS = 0.20f; v.envR = 0.26f; v.envHold = 0.06f; break;
        case 8: v.envA = 0.45f; v.envD = 0.55f; v.envS = 0.60f; v.envR = 1.10f; v.envHold = 0.55f; break;
        case 9: v.envA = 0.001f; v.envD = 0.22f; v.envS = 0.0f; v.envR = 0.02f; v.envHold = 0.0f; break;
        case 10:
            v.envA = tr.attack.load();
            v.envD = tr.decay.load();
            v.envS = tr.sustain.load();
            v.envR = tr.release.load();
            v.envHold = tr.hold.load();
            break;
        case 11: v.envA = 0.001f; v.envD = 0.001f; v.envS = 1.0f; v.envR = 0.01f; v.envHold = 1000.0f; break;
        case 12: v.envA = 0.001f; v.envD = 0.001f; v.envS = 1.0f; v.envR = 0.01f; v.envHold = 1000.0f; break;
        case 13: v.envA = 0.28f; v.envD = 0.70f; v.envS = 0.20f; v.envR = 0.45f; v.envHold = 0.05f; break;
        case 14: v.envA = 0.001f; v.envD = 0.02f * v.drumDecay; v.envS = 0.0f; v.envR = 0.01f; v.envHold = 0.0f; break;
        default: break;
    }

    if (sound == 11)
    {
        const float jitter = (v.rng.nextFloat() * 2.0f - 1.0f) * tr.grainJitter.load() * 7.0f;
        const float pitch = tr.grainPitch.load() + jitter + modulationFor(3) * 12.0f;
        const float freeze = macros_[0].load();
        const float sizeMod = juce::jlimit(0.2f, 3.0f, 1.0f + modulationFor(1));
        const float posMod = modulationFor(2);

        if (v.grainLive)
        {
            v.sampleInc = std::pow(2.0, (double) pitch / 12.0);
            v.samplePos = 0.0;
            v.grainLen = juce::jmax(64.0, (double) tr.grainSize.load() * sizeMod * sampleRate_
                                          * (1.0 + macros_[2].load() * 0.5f));
            v.grainCounter = 0.0;
            v.reverse = v.rng.nextFloat() < tr.grainReverse.load();
        }
        else if (auto smp = getSampleForTrack(trackIndex))
        {
            const int len = smp->buffer.getNumSamples();
            if (len > 1)
            {
                v.sample = smp;
                const double baseInc = smp->sampleRate / sampleRate_;
                v.sampleInc = baseInc * std::pow(2.0, pitch / 12.0);
                const float position = juce::jlimit(0.0f, 0.98f, tr.grainPos.load() + posMod * 0.5f);
                v.samplePos = position * len;
                v.grainLen = juce::jmax(64.0, (double) tr.grainSize.load() * sizeMod * sampleRate_
                                              * (1.0 + macros_[2].load() * 0.5f));
                v.grainCounter = 0.0;
                v.reverse = v.rng.nextFloat() < tr.grainReverse.load();
            }
        }
    }
    else if (sound == 12)
    {
        if (auto smp = getSampleForTrack(trackIndex))
        {
            const int len = smp->buffer.getNumSamples();
            if (len > 1)
            {
                v.sample = smp;
                v.samplePos = 0.0;
                v.sampleInc = (smp->sampleRate / sampleRate_)
                              * std::pow(2.0, (double) tr.grainPitch.load() / 12.0);
                v.clip = true;
            }
        }
    }
}

float AcnaMicrojamProcessor::renderVoice(Voice& v)
{
    if (v.delaySamples > 0)
    {
        --v.delaySamples;
        return 0.0f;
    }

    const float sr = static_cast<float>(sampleRate_);
    v.t += 1.0f / sr;

    float env = 1.0f;
    if (v.sound != 11 && v.sound != 12)
    {
        switch (v.stage)
        {
            case 0:
                v.env += 1.0f / juce::jmax(0.0005f, v.envA * sr);
                if (v.env >= 1.0f) { v.env = 1.0f; v.stage = 1; v.holdCounter = 0.0f; }
                break;
            case 1:
                v.env -= (1.0f - v.envS) / juce::jmax(0.0005f, v.envD * sr);
                if (v.env <= v.envS) { v.env = v.envS; v.stage = 2; v.holdCounter = 0.0f; }
                break;
            case 2:
                v.holdCounter += 1.0f / sr;
                if (v.holdCounter >= v.envHold) v.stage = 3;
                break;
            case 3:
                v.env -= (v.envS > 0.0001f ? v.envS : 1.0f) / juce::jmax(0.0005f, v.envR * sr);
                if (v.env <= 0.0f) { v.env = 0.0f; v.stage = 4; v.active = false; }
                break;
            default:
                v.active = false;
                break;
        }
        env = v.env;
    }

    float s = 0.0f;

    switch (v.sound)
    {
        case 0: // kick
        {
            const float f = (45.0f + 110.0f * std::exp(-v.t * 35.0f)) * v.drumPitch;
            v.phase += f / sr; if (v.phase >= 1.0f) v.phase -= 1.0f;
            s = std::sin(2.0f * kPi * v.phase);
            if (v.t < 0.02f) s += (v.rng.nextFloat() * 2.0f - 1.0f) * 0.35f * v.drumNoise;
            break;
        }
        case 1: // sub
        {
            v.phase += v.freq / sr; if (v.phase >= 1.0f) v.phase -= 1.0f;
            s = std::sin(2.0f * kPi * v.phase) + 0.15f * std::sin(4.0f * kPi * v.phase);
            break;
        }
        case 2: // hat
        case 3: // shaker
        {
            const float n = v.rng.nextFloat() * 2.0f - 1.0f;
            const float hp = n - v.noisePrev;
            v.noisePrev = n;
            s = hp * (v.sound == 3 ? 0.55f : 0.85f) * v.drumNoise * v.drumTone;
            break;
        }
        case 4: // rim
        {
            const float p = v.drumPitch;
            s = (std::sin(2.0f * kPi * 1760.0f * p * v.t)
                 + 0.5f * std::sin(2.0f * kPi * 2480.0f * p * v.t)
                 + 0.3f * std::sin(2.0f * kPi * 3170.0f * p * v.t)) * 0.5f * v.drumNoise;
            break;
        }
        case 5: // snare
        {
            const float n = v.rng.nextFloat() * 2.0f - 1.0f;
            const float p = v.drumPitch;
            s = n * 0.7f * v.drumNoise + 0.4f * std::sin(2.0f * kPi * 180.0f * p * v.t);
            break;
        }
        case 6: // bass
        {
            v.phase += v.freq / sr; if (v.phase >= 1.0f) v.phase -= 1.0f;
            const float saw = 2.0f * v.phase - 1.0f;
            const float sub = std::sin(2.0f * kPi * (v.freq * 0.5f) * v.t);
            const float x = saw * 0.7f + sub * 0.3f;
            const float cutoff = v.cutoff * (0.5f + 2.2f * std::exp(-v.t * 7.0f));
            const float coef = 1.0f - std::exp(-2.0f * kPi * juce::jlimit(60.0f, 12000.0f, cutoff) / sr);
            v.lp += (x - v.lp) * coef;
            s = v.lp;
            break;
        }
        case 7: // stab
        case 8: // pad
        {
            static const float stabRatios[4] = { 1.0f, 1.1892f, 1.4983f, 2.0f };
            static const float padRatios[4] = { 1.0f, 1.4983f, 2.0f, 2.3784f };
            const float* ratios = (v.sound == 7) ? stabRatios : padRatios;
            float x = 0.0f;
            for (int i = 0; i < 4; ++i)
            {
                const float det = std::pow(2.0f, ((i - 1.5f) * v.detune) / 1200.0f);
                v.phases[i] += (v.freq * ratios[i] * det) / sr;
                if (v.phases[i] >= 1.0f) v.phases[i] -= 1.0f;
                x += waveAt(v.rng, v.wave, v.phases[i]) * 0.25f;
            }
            const float coef = 1.0f - std::exp(-2.0f * kPi * juce::jlimit(80.0f, 12000.0f, v.cutoff) / sr);
            v.lp += (x - v.lp) * coef;
            s = v.lp;
            break;
        }
        case 9: // blip
        {
            const float f = v.freq * (1.0f + 0.6f * std::exp(-v.t * 20.0f));
            v.phase += f / sr; if (v.phase >= 1.0f) v.phase -= 1.0f;
            s = std::sin(2.0f * kPi * v.phase);
            break;
        }
        case 10: // synth
        {
            v.phase += v.freq / sr; if (v.phase >= 1.0f) v.phase -= 1.0f;
            const float x = waveAt(v.rng, v.wave, v.phase);
            const float coef = 1.0f - std::exp(-2.0f * kPi * juce::jlimit(80.0f, 16000.0f, v.cutoff) / sr);
            v.lp += (x - v.lp) * coef;
            s = v.lp;
            break;
        }
        case 11: // grain
        {
            if (v.grainLive)
            {
                if (liveL_.size() < 8) { v.active = false; return 0.0f; }

                const double readPos = static_cast<double>(liveWrite_ - liveDelay_) + v.samplePos;
                s = readLiveSample(readPos);

                const double fracGrain = v.grainCounter / juce::jmax(1.0, v.grainLen);
                const float win = 0.5f - 0.5f * std::cos(2.0f * kPi * static_cast<float>(fracGrain));
                s *= win;

                v.samplePos += v.reverse ? -v.sampleInc : v.sampleInc;
                v.grainCounter += 1.0;
                if (v.grainCounter >= v.grainLen) { v.active = false; return s; }
                break;
            }

            if (!v.sample) { v.active = false; return 0.0f; }
            const auto& b = v.sample->buffer;
            const int len = b.getNumSamples();
            if (len < 2) { v.active = false; return 0.0f; }

            double pos = v.samplePos;
            if (pos < 0.0) pos += len;
            if (pos >= len) pos -= len;
            const int i0 = static_cast<int>(pos);
            const int i1 = (i0 + 1) % len;
            const float frac = static_cast<float>(pos - i0);
            const float s0 = b.getSample(0, i0);
            const float s1 = b.getSample(0, i1);
            s = s0 + (s1 - s0) * frac;

            const double fracGrain = v.grainCounter / juce::jmax(1.0, v.grainLen);
            const float win = 0.5f - 0.5f * std::cos(2.0f * kPi * static_cast<float>(fracGrain));
            s *= win;

            v.samplePos += v.reverse ? -v.sampleInc : v.sampleInc;
            v.grainCounter += 1.0;
            if (v.grainCounter >= v.grainLen) { v.active = false; return s; }
            break;
        }
        case 12: // sample one-shot
        {
            if (!v.sample) { v.active = false; return 0.0f; }
            const auto& b = v.sample->buffer;
            const int len = b.getNumSamples();
            if (v.samplePos >= len) { v.active = false; return 0.0f; }

            const int i0 = static_cast<int>(v.samplePos);
            const int i1 = juce::jmin(len - 1, i0 + 1);
            const float frac = static_cast<float>(v.samplePos - i0);
            const float s0 = b.getSample(0, i0);
            const float s1 = b.getSample(0, i1);
            s = s0 + (s1 - s0) * frac;

            const double fadeSamples = juce::jmax(1.0, 0.005 * sampleRate_);
            const float fadeIn = static_cast<float>(juce::jmin(1.0, v.samplePos / fadeSamples));
            const float fadeOut = static_cast<float>(juce::jmin(1.0, (len - v.samplePos) / fadeSamples));
            s *= fadeIn * fadeOut;

            v.samplePos += v.sampleInc;
            if (v.samplePos >= len) { v.active = false; return s; }
            break;
        }
        case 13: // texture
        {
            const float n = v.rng.nextFloat() * 2.0f - 1.0f;
            const float cutoff = juce::jlimit(200.0f, 9000.0f, v.cutoff * (0.5f + 0.5f * std::sin(v.t * 4.0f)));
            const float coef = 1.0f - std::exp(-2.0f * kPi * cutoff / sr);
            v.lp += (n - v.lp) * coef;
            s = v.lp;
            break;
        }
        case 14: // click
        default:
        {
            s = (v.rng.nextFloat() * 2.0f - 1.0f) * v.drumNoise;
            break;
        }
    }

    if (v.sound != 11 && v.sound != 12)
        s *= env;

    return s;
}

std::shared_ptr<AcnaMicrojamProcessor::SampleData> AcnaMicrojamProcessor::getSample() const
{
    const juce::SpinLock::ScopedLockType sl(sampleLock_);
    return sampleBanks_[0];
}

std::shared_ptr<AcnaMicrojamProcessor::SampleData> AcnaMicrojamProcessor::getSampleForTrack(int trackIndex) const
{
    const juce::SpinLock::ScopedLockType sl(sampleLock_);
    int bank = 0;
    if (trackIndex >= 0 && trackIndex < kTracks)
        bank = juce::jlimit(0, kBanks - 1, tracks_[static_cast<size_t>(trackIndex)].sampleSource.load());
    return sampleBanks_[static_cast<size_t>(bank)];
}

float AcnaMicrojamProcessor::readLiveSample(double position) const
{
    const int size = static_cast<int>(liveL_.size());
    if (size < 4) return 0.0f;

    double p = std::fmod(position, static_cast<double>(size));
    if (p < 0.0) p += size;
    const int i0 = static_cast<int>(p);
    const int i1 = (i0 + 1) % size;
    const float frac = static_cast<float>(p - i0);
    const float s0 = liveL_[static_cast<size_t>(i0)];
    const float s1 = liveL_[static_cast<size_t>(i1)];
    return s0 + (s1 - s0) * frac;
}

void AcnaMicrojamProcessor::loadSample(const juce::File& file)
{
    loadSampleToBank(file, 0);
}

void AcnaMicrojamProcessor::loadSampleToBank(const juce::File& file, int bank)
{
    if (!file.existsAsFile()) return;
    bank = juce::jlimit(0, kBanks - 1, bank);

    juce::AudioFormatManager fm;
    fm.registerBasicFormats();
    std::unique_ptr<juce::AudioFormatReader> reader(fm.createReaderFor(file));
    if (reader == nullptr) return;

    auto data = std::make_shared<SampleData>();
    data->sampleRate = reader->sampleRate;
    const auto maxSamples = static_cast<juce::int64>(reader->sampleRate * 60.0);
    const auto length = static_cast<int>(juce::jmin(reader->lengthInSamples, maxSamples));
    const int channels = juce::jlimit(1, 2, static_cast<int>(reader->numChannels));
    data->buffer.setSize(channels, juce::jmax(1, length));
    data->buffer.clear();
    reader->read(&data->buffer, 0, length, 0, true, channels > 1);

    {
        const juce::SpinLock::ScopedLockType sl(sampleLock_);
        sampleBanks_[static_cast<size_t>(bank)] = data;
        bankNames_[static_cast<size_t>(bank)] = file.getFileNameWithoutExtension().toUpperCase();
        bankPaths_[static_cast<size_t>(bank)] = file.getFullPathName();
    }
    apvts.state.setProperty("bankPath" + juce::String(bank), file.getFullPathName(), nullptr);
    addLog("BANK " + juce::String::charToString(static_cast<juce::juce_wchar>('A' + bank))
           + " · " + file.getFileName().toUpperCase());
}

juce::String AcnaMicrojamProcessor::bankName(int bank) const
{
    const juce::SpinLock::ScopedLockType sl(sampleLock_);
    if (bank < 0 || bank >= kBanks) return {};
    return bankNames_[static_cast<size_t>(bank)];
}

bool AcnaMicrojamProcessor::bankLoaded(int bank) const
{
    const juce::SpinLock::ScopedLockType sl(sampleLock_);
    return bank >= 0 && bank < kBanks && sampleBanks_[static_cast<size_t>(bank)] != nullptr;
}

juce::String AcnaMicrojamProcessor::sampleName() const
{
    return bankName(0);
}

juce::String AcnaMicrojamProcessor::samplePath() const
{
    const juce::SpinLock::ScopedLockType sl(sampleLock_);
    return bankPaths_[0];
}

AcnaMicrojamProcessor::TrackSnapshot AcnaMicrojamProcessor::captureTrack(int index) const
{
    const auto& tr = tracks_[static_cast<size_t>(index)];
    TrackSnapshot s;
    s.steps = tr.stepsMask.load();
    s.length = tr.length.load();
    s.algorithm = tr.algorithm.load();
    s.clock = tr.clock.load();
    s.phase = tr.phase.load();
    s.ratchet = tr.ratchet.load();
    s.density = tr.density.load();
    s.mutation = tr.mutation.load();
    s.probability = tr.probability.load();
    s.timing = tr.timing.load();
    s.sampleSource = tr.sampleSource.load();
    s.wave = tr.wave.load();
    s.attack = tr.attack.load();
    s.decay = tr.decay.load();
    s.sustain = tr.sustain.load();
    s.release = tr.release.load();
    s.hold = tr.hold.load();
    s.cutoff = tr.cutoff.load();
    s.detune = tr.detune.load();
    s.grainPos = tr.grainPos.load();
    s.grainSize = tr.grainSize.load();
    s.grainDensity = tr.grainDensity.load();
    s.grainPitch = tr.grainPitch.load();
    s.grainReverse = tr.grainReverse.load();
    s.grainJitter = tr.grainJitter.load();
    s.grainSend = tr.grainSend.load();
    s.grainLive = tr.grainLive.load();
    s.drumPitch = tr.drumPitch.load();
    s.drumDecay = tr.drumDecay.load();
    s.drumTone = tr.drumTone.load();
    s.drumNoise = tr.drumNoise.load();
    s.mute = tr.mute.load();
    return s;
}

void AcnaMicrojamProcessor::applySnapshot(int index, const TrackSnapshot& s)
{
    auto& tr = tracks_[static_cast<size_t>(index)];
    tr.stepsMask.store(s.steps);
    tr.length.store(s.length);
    tr.algorithm.store(s.algorithm);
    tr.clock.store(s.clock);
    tr.phase.store(s.phase);
    tr.ratchet.store(s.ratchet);
    tr.density.store(s.density);
    tr.mutation.store(s.mutation);
    tr.probability.store(s.probability);
    tr.timing.store(s.timing);
    tr.sampleSource.store(s.sampleSource);
    tr.wave.store(s.wave);
    tr.attack.store(s.attack);
    tr.decay.store(s.decay);
    tr.sustain.store(s.sustain);
    tr.release.store(s.release);
    tr.hold.store(s.hold);
    tr.cutoff.store(s.cutoff);
    tr.detune.store(s.detune);
    tr.grainPos.store(s.grainPos);
    tr.grainSize.store(s.grainSize);
    tr.grainDensity.store(s.grainDensity);
    tr.grainPitch.store(s.grainPitch);
    tr.grainReverse.store(s.grainReverse);
    tr.grainJitter.store(s.grainJitter);
    tr.grainSend.store(s.grainSend);
    tr.grainLive.store(s.grainLive);
    tr.drumPitch.store(s.drumPitch);
    tr.drumDecay.store(s.drumDecay);
    tr.drumTone.store(s.drumTone);
    tr.drumNoise.store(s.drumNoise);
    tr.mute.store(s.mute);
}

void AcnaMicrojamProcessor::storeScene(int index)
{
    if (index < 0 || index >= kScenes) return;
    auto& scene = scenes_[static_cast<size_t>(index)];
    for (int i = 0; i < kTracks; ++i)
        scene.tracks[static_cast<size_t>(i)] = captureTrack(i);
    scene.filled = true;
    addLog("SCENE " + juce::String::charToString(static_cast<juce::juce_wchar>('A' + index)) + " · stored");
}

void AcnaMicrojamProcessor::recallScene(int index)
{
    if (index < 0 || index >= kScenes) return;
    const auto& scene = scenes_[static_cast<size_t>(index)];
    if (!scene.filled) return;
    for (int i = 0; i < kTracks; ++i)
        applySnapshot(i, scene.tracks[static_cast<size_t>(i)]);
    sceneIndex_ = index;
}

bool AcnaMicrojamProcessor::sceneFilled(int index) const
{
    return index >= 0 && index < kScenes && scenes_[static_cast<size_t>(index)].filled;
}

void AcnaMicrojamProcessor::setChainOn(int index, bool on)
{
    if (index >= 0 && index < kScenes)
        sceneChainOn_[static_cast<size_t>(index)].store(on);
}

bool AcnaMicrojamProcessor::getChainOn(int index) const
{
    return index >= 0 && index < kScenes && sceneChainOn_[static_cast<size_t>(index)].load();
}

void AcnaMicrojamProcessor::setSceneBars(int bars)
{
    sceneBars_.store(juce::jlimit(1, 64, bars));
}

void AcnaMicrojamProcessor::setMacro(int index, float value)
{
    if (index >= 0 && index < 6)
        macros_[static_cast<size_t>(index)].store(juce::jlimit(0.0f, 1.0f, value));
}

float AcnaMicrojamProcessor::macroValue(int index) const
{
    return (index >= 0 && index < 6) ? macros_[static_cast<size_t>(index)].load() : 0.0f;
}

void AcnaMicrojamProcessor::updateModulation(double blockSeconds)
{
    for (int i = 0; i < kMods; ++i)
    {
        auto& m = mods_[static_cast<size_t>(i)];
        const float rate = juce::jlimit(0.01f, 8.0f, m.rate.load());
        const float inc = static_cast<float>(blockSeconds * rate);
        modPhase_[i] += inc;
        bool wrapped = false;
        if (modPhase_[i] >= 1.0f)
        {
            modPhase_[i] -= std::floor(modPhase_[i]);
            wrapped = true;
        }

        float v = 0.0f;
        switch (juce::jlimit(0, 4, m.source.load()))
        {
            case 0: v = std::sin(2.0f * kPi * modPhase_[i]); break;
            case 1: v = 1.0f - 4.0f * std::abs(modPhase_[i] - 0.5f); break;
            case 2:
                if (wrapped) modHold_[i] = modRng_.nextFloat() * 2.0f - 1.0f;
                v = modHold_[i];
                break;
            case 3:
                if (wrapped)
                    modWalk_[i] = juce::jlimit(-1.0f, 1.0f,
                        modWalk_[i] + (modRng_.nextFloat() * 2.0f - 1.0f) * 0.35f);
                v = modWalk_[i];
                break;
            case 4:
            default:
                v = 0.5f * std::sin(2.0f * kPi * modPhase_[i])
                    + 0.5f * (1.0f - 4.0f * std::abs(modPhase_[i] - 0.5f));
                break;
        }

        modValues_[static_cast<size_t>(i)].store(v * juce::jlimit(0.0f, 1.0f, m.depth.load()));
    }
}

float AcnaMicrojamProcessor::modulationFor(int dest) const
{
    float sum = 0.0f;
    for (int i = 0; i < kMods; ++i)
        if (mods_[static_cast<size_t>(i)].dest.load() == dest)
            sum += modValues_[static_cast<size_t>(i)].load();
    return juce::jlimit(-1.0f, 1.0f, sum);
}

void AcnaMicrojamProcessor::setModSource(int index, int source)
{
    if (index >= 0 && index < kMods)
        mods_[static_cast<size_t>(index)].source.store(juce::jlimit(0, 4, source));
}

void AcnaMicrojamProcessor::setModDest(int index, int dest)
{
    if (index >= 0 && index < kMods)
        mods_[static_cast<size_t>(index)].dest.store(juce::jlimit(0, kModDests - 1, dest));
}

void AcnaMicrojamProcessor::setModRate(int index, float hz)
{
    if (index >= 0 && index < kMods)
        mods_[static_cast<size_t>(index)].rate.store(juce::jlimit(0.01f, 8.0f, hz));
}

void AcnaMicrojamProcessor::setModDepth(int index, float depth)
{
    if (index >= 0 && index < kMods)
        mods_[static_cast<size_t>(index)].depth.store(juce::jlimit(0.0f, 1.0f, depth));
}

int AcnaMicrojamProcessor::modSource(int index) const
{
    return (index >= 0 && index < kMods) ? mods_[static_cast<size_t>(index)].source.load() : 0;
}

int AcnaMicrojamProcessor::modDest(int index) const
{
    return (index >= 0 && index < kMods) ? mods_[static_cast<size_t>(index)].dest.load() : 0;
}

float AcnaMicrojamProcessor::modRate(int index) const
{
    return (index >= 0 && index < kMods) ? mods_[static_cast<size_t>(index)].rate.load() : 0.0f;
}

float AcnaMicrojamProcessor::modDepth(int index) const
{
    return (index >= 0 && index < kMods) ? mods_[static_cast<size_t>(index)].depth.load() : 0.0f;
}

float AcnaMicrojamProcessor::modValue(int index) const
{
    return (index >= 0 && index < kMods) ? modValues_[static_cast<size_t>(index)].load() : 0.0f;
}

void AcnaMicrojamProcessor::requestResample(int bars)
{
    if (captureBusy_.load()) return;

    if (!playing_.load())
        togglePlay();

    bars = juce::jlimit(1, 8, bars);
    double seconds = (stepSamples_ > 4.0 && sampleRate_ > 0.0)
                   ? (bars * 16.0 * stepSamples_ / sampleRate_)
                   : 4.0;
    seconds = juce::jlimit(0.5, 20.0, seconds);
    const int len = juce::jmax(2, static_cast<int>(seconds * sampleRate_));

    captureBuffer_.setSize(1, len, false, true, false);
    captureBuffer_.clear();
    captureBars_ = bars;
    capturePos_ = 0;
    captureBusy_.store(true);
    captureActive_.store(true);
    addLog("RESAMPLE · capturing " + juce::String(bars) + " bars");
}

void AcnaMicrojamProcessor::finalizeCapture()
{
    if (captureBuffer_.getNumSamples() > 2)
    {
        auto data = std::make_shared<SampleData>();
        data->sampleRate = sampleRate_;
        data->buffer.makeCopyOf(captureBuffer_, true);

        {
            const juce::SpinLock::ScopedLockType sl(sampleLock_);
            sampleBanks_[1] = data;
            bankNames_[1] = "RESAMPLE " + juce::String(captureBars_) + " BAR";
            bankPaths_[1].clear();
        }
        addLog("RESAMPLE · " + juce::String(captureBars_) + " bars -> bank B");
    }

    captureBusy_.store(false);
}

void AcnaMicrojamProcessor::handleAsyncUpdate()
{
    finalizeCapture();
}

juce::String AcnaMicrojamProcessor::resampleName() const
{
    return bankName(1);
}

void AcnaMicrojamProcessor::setMidiClockOut(bool on)
{
    midiClockOut_.store(on);
    addLog(on ? "MIDI CLOCK OUT · on" : "MIDI CLOCK OUT · off");
}

int AcnaMicrojamProcessor::macroCC(int index) const
{
    return (index >= 0 && index < 6) ? macroCC_[static_cast<size_t>(index)].load() : -1;
}

void AcnaMicrojamProcessor::setMacroCC(int index, int cc)
{
    if (index < 0 || index >= 6) return;
    const int value = juce::jlimit(-1, 127, cc);
    macroCC_[static_cast<size_t>(index)].store(value);
    if (value < 0)
        midiLearnMacro_.store(-1);
    addLog("MACRO " + juce::String(index + 1) + (value < 0 ? " · CC cleared" : " · CC " + juce::String(value)));
}

int AcnaMicrojamProcessor::readVisual(float* dest, int numSamples) const
{
    const int n = juce::jlimit(1, kVizSize, numSamples);
    const int w = vizWrite_.load();
    for (int i = 0; i < n; ++i)
    {
        const int idx = (w - n + i + kVizSize * 2) % kVizSize;
        dest[i] = vizBuffer_[static_cast<size_t>(idx)].load();
    }
    return n;
}

int AcnaMicrojamProcessor::grainCounter(int track) const
{
    return (track >= 0 && track < kTracks) ? grainCounters_[static_cast<size_t>(track)].load() : 0;
}

void AcnaMicrojamProcessor::addLog(const juce::String& line)
{
    const juce::SpinLock::ScopedLockType sl(logLock_);
    const int index = logWrite_.load();
    logLines_[static_cast<size_t>(index % kLogSize)] = line;
    logWrite_.store(index + 1);
}

juce::String AcnaMicrojamProcessor::logLineAgo(int index) const
{
    const juce::SpinLock::ScopedLockType sl(logLock_);
    const int total = logWrite_.load();
    if (index < 0 || index >= juce::jmin(total, kLogSize)) return {};
    const int pos = (total - 1 - index) % kLogSize;
    return logLines_[static_cast<size_t>(pos)];
}

void AcnaMicrojamProcessor::advanceChain()
{
    for (int k = 1; k <= kScenes; ++k)
    {
        const int idx = chainOrder_[(chainPos_ + k) % kScenes];
        if (sceneFilled(idx) && getChainOn(idx))
        {
            recallScene(idx);
            chainPos_ = (chainPos_ + k) % kScenes;
            return;
        }
    }
}

int AcnaMicrojamProcessor::songSceneAt(int i) const
{
    if (i < 0 || i >= kSongMax || i >= songCount_.load()) return -1;
    return juce::jlimit(0, kScenes - 1, songScene_[static_cast<size_t>(i)].load());
}

int AcnaMicrojamProcessor::songBarsAt(int i) const
{
    if (i < 0 || i >= kSongMax) return 1;
    return juce::jlimit(1, 64, songBars_[static_cast<size_t>(i)].load());
}

void AcnaMicrojamProcessor::addSongEntry(int scene, int bars)
{
    const int count = songCount_.load();
    if (count >= kSongMax) return;
    songScene_[static_cast<size_t>(count)].store(juce::jlimit(0, kScenes - 1, scene));
    songBars_[static_cast<size_t>(count)].store(juce::jlimit(1, 64, bars));
    songCount_.store(count + 1);
}

void AcnaMicrojamProcessor::removeSongEntry(int index)
{
    const int count = songCount_.load();
    if (index < 0 || index >= count) return;
    for (int i = index; i < count - 1; ++i)
    {
        songScene_[static_cast<size_t>(i)].store(songScene_[static_cast<size_t>(i + 1)].load());
        songBars_[static_cast<size_t>(i)].store(songBars_[static_cast<size_t>(i + 1)].load());
    }
    songCount_.store(count - 1);
    songStarted_.store(false);
}

void AcnaMicrojamProcessor::setSongEntry(int index, int scene, int bars)
{
    if (index < 0 || index >= songCount_.load()) return;
    songScene_[static_cast<size_t>(index)].store(juce::jlimit(0, kScenes - 1, scene));
    songBars_[static_cast<size_t>(index)].store(juce::jlimit(1, 64, bars));
    songStarted_.store(false);
}

void AcnaMicrojamProcessor::applySongEntry(int index)
{
    if (index < 0 || index >= songCount_.load()) return;
    const int scene = songScene_[static_cast<size_t>(index)].load();
    if (sceneFilled(scene))
        recallScene(scene);
}

void AcnaMicrojamProcessor::processBlock(juce::AudioBuffer<float>& buffer, juce::MidiBuffer& midi)
{
    juce::ScopedNoDenormals noDenormals;
    const int numSamples = buffer.getNumSamples();
    if (numSamples <= 0) return;

    inputScratch_.clear();
    float inPeak = 0.0f;
    if (getBusCount(true) > 0 && getChannelCountOfBus(true, 0) > 0)
    {
        auto input = getBusBuffer(buffer, true, 0);
        const int inCh = juce::jmin(2, input.getNumChannels());
        const int todo = juce::jmin(numSamples, inputScratch_.getNumSamples());
        for (int ch = 0; ch < inCh; ++ch)
        {
            inputScratch_.copyFrom(ch, 0, input, ch, 0, todo);
            const float* src = inputScratch_.getReadPointer(ch);
            for (int n = 0; n < todo; ++n)
                inPeak = juce::jmax(inPeak, std::abs(src[n]));
        }
    }
    inputLevel_.store(inPeak);
    buffer.clear();
    if (buffer.getNumChannels() < 2) return;

    const float bpm = juce::jlimit(40.0f, 220.0f, paramValue("bpm"));
    float delayMix = paramValue("delayMix");
    float delayFeedback = paramValue("delayFeedback");
    const float delayTime = paramValue("delayTime");
    float reverbMix = paramValue("reverbMix");
    const float reverbSize = paramValue("reverbSize");
    float filter = paramValue("filter");
    float drive = paramValue("drive");
    const float tapeMix = paramValue("tape");
    const float springMix = paramValue("spring");
    const float master = paramValue("master");

    for (const auto metadata : midi)
    {
        const auto msg = metadata.getMessage();
        if (!msg.isController()) continue;

        const int cc = msg.getControllerNumber();
        const int value = msg.getControllerValue();
        midiActivity_.store(static_cast<float>(value) / 127.0f);

        const int learn = midiLearnMacro_.load();
        if (learn >= 0 && learn < 6)
        {
            macroCC_[static_cast<size_t>(learn)].store(cc);
            setMacro(learn, static_cast<float>(value) / 127.0f);
            midiLearnMacro_.store(-1);
        }
        else
        {
            for (int i = 0; i < 6; ++i)
                if (macroCC_[static_cast<size_t>(i)].load() == cc)
                    setMacro(i, static_cast<float>(value) / 127.0f);
        }
    }

    updateModulation(numSamples / sampleRate_);

    const float throwV = macros_[1].load();
    const float tideV = macros_[3].load();
    const float erodeV = macros_[4].load();
    const float bloomV = macros_[5].load();
    const float tideWave = std::sin(globalStep_ * 0.02f);
    filter *= (1.0f + bloomV * 0.6f - erodeV * 0.45f + tideWave * tideV * 0.35f);
    filter *= std::pow(2.0f, modulationFor(9) * 2.0f);
    filter = juce::jlimit(120.0f, 18000.0f, filter);
    delayFeedback = juce::jlimit(0.0f, 0.88f, delayFeedback + throwV * 0.2f + modulationFor(10) * 0.2f);
    delayMix = juce::jlimit(0.0f, 1.0f, delayMix + throwV * 0.25f);
    reverbMix = juce::jlimit(0.0f, 1.0f, reverbMix + bloomV * 0.2f);
    drive = juce::jlimit(0.0f, 1.0f, drive + erodeV * 0.2f + modulationFor(11) * 0.2f);

    stepSamples_ = sampleRate_ * 60.0 / bpm / 4.0;

    if (playing_.load())
    {
        const bool songActive = songMode_.load() && songCount_.load() > 0;

        if (songActive)
        {
            if (!songStarted_.load())
            {
                songIndex_.store(0);
                songStep_ = 0;
                applySongEntry(0);
                songStarted_.store(true);
            }

            const int len = juce::jmax(1, songBarsAt(songIndex_.load())) * 16;
            if (songStep_ >= len)
            {
                songIndex_.store((songIndex_.load() + 1) % songCount_.load());
                songStep_ = 0;
                applySongEntry(songIndex_.load());
            }
        }
        else
        {
            const int sceneSteps = juce::jmax(1, sceneBars_.load()) * 16;
            if (chainEnabled_.load() && globalStep_ > 0 && globalStep_ % sceneSteps == 0)
                advanceChain();
        }

        if (stepCounter_ <= 0.0)
        {
            currentStep_.store(globalStep_ % kSteps);
            scheduleStep(globalStep_);
            globalStep_ = (globalStep_ + 1) % 1000000;
            if (songActive)
                ++songStep_;
            stepCounter_ += stepSamples_;
        }
        stepCounter_ -= numSamples;
        if (stepCounter_ < -stepSamples_)
            stepCounter_ = 0.0;
    }
    else
    {
        currentStep_.store(-1);
    }

    const bool nowPlaying = playing_.load();
    if (midiClockOut_.load())
    {
        if (nowPlaying)
        {
            if (!midiWasPlaying_)
            {
                midi.addEvent(juce::MidiMessage::midiStart(), 0);
                midiClockCounter_ = 0.0;
            }

            double counter = midiClockCounter_;
            for (int n = 0; n < numSamples; ++n)
            {
                if (counter <= 0.0)
                {
                    midi.addEvent(juce::MidiMessage::midiClock(), n);
                    counter += stepSamples_ / 6.0;
                }
                counter -= 1.0;
            }
            midiClockCounter_ = counter;
        }
        else if (midiWasPlaying_)
        {
            midi.addEvent(juce::MidiMessage::midiStop(), 0);
        }
    }
    midiWasPlaying_ = nowPlaying;

    dryBuf_.setSize(2, numSamples, false, false, true);
    revBuf_.setSize(2, numSamples, false, false, true);
    dryBuf_.clear();
    revBuf_.clear();

    const int delaySize = static_cast<int>(delayL_.size());
    if (delaySize <= 2) { buffer.clear(); return; }

    const int delaySamples = juce::jlimit(1, delaySize - 1,
        static_cast<int>(delayTime * sampleRate_));

    for (int n = 0; n < numSamples; ++n)
    {
        float l = 0.0f, r = 0.0f;
        float dl = 0.0f, dr = 0.0f;
        float rv = 0.0f;
        float liveSum = 0.0f;

        if (liveInput_.load() && n < inputScratch_.getNumSamples())
        {
            const float l = inputScratch_.getSample(0, n);
            const float r = inputScratch_.getNumChannels() > 1 ? inputScratch_.getSample(1, n) : l;
            liveSum += 0.5f * (l + r);
        }

        for (auto& v : voices_)
        {
            if (!v.active) continue;
            const float s = renderVoice(v);
            if (!v.active && std::abs(s) < 1.0e-7f) continue;

            const float angle = (v.pan + 1.0f) * 0.25f * kPi;
            const float gl = std::cos(angle);
            const float gr = std::sin(angle);
            const float g = v.gain * v.vel;
            const float sendA = juce::jlimit(0.0f, 1.0f, v.sendA + throwV * 0.6f);
            const float sendB = juce::jlimit(0.0f, 1.0f, v.sendB + bloomV * 0.3f);

            l += s * g * gl;
            r += s * g * gr;
            dl += s * g * gl * sendA;
            dr += s * g * gr * sendA;
            rv += s * g * sendB * 0.5f;

            if (!v.grainLive && v.grainSend > 0.0001f)
                liveSum += s * g * (0.5f * (gl + gr)) * v.grainSend;
        }

        if (!liveL_.empty())
        {
            const int liveSize = static_cast<int>(liveL_.size());
            liveL_[static_cast<size_t>(liveWrite_)] = liveSum;
            liveR_[static_cast<size_t>(liveWrite_)] = liveSum;
            liveWrite_ = (liveWrite_ + 1) % liveSize;
        }

        const int read = (delayWrite_ - delaySamples + delaySize) % delaySize;
        const float dlyL = delayL_[static_cast<size_t>(read)];
        const float dlyR = delayR_[static_cast<size_t>(read)];

        l += dlyL * delayMix;
        r += dlyR * delayMix;

        delayL_[static_cast<size_t>(delayWrite_)] = dl + dlyR * delayFeedback;
        delayR_[static_cast<size_t>(delayWrite_)] = dr + dlyL * delayFeedback;
        delayWrite_ = (delayWrite_ + 1) % delaySize;

        dryBuf_.setSample(0, n, l);
        dryBuf_.setSample(1, n, r);
        revBuf_.setSample(0, n, rv);
        revBuf_.setSample(1, n, rv);
    }

    juce::Reverb::Parameters rp;
    rp.roomSize = juce::jlimit(0.0f, 1.0f, reverbSize);
    rp.damping = 0.55f;
    rp.wetLevel = 1.0f;
    rp.dryLevel = 0.0f;
    rp.width = 1.0f;
    reverb_.setParameters(rp);
    reverb_.processStereo(revBuf_.getWritePointer(0), revBuf_.getWritePointer(1), numSamples);

    const float filterCoef = 1.0f - std::exp(-2.0f * kPi * juce::jlimit(30.0f, 18000.0f, filter) / static_cast<float>(sampleRate_));
    const float driveK = 1.0f + drive * 8.0f;

    float* out0 = buffer.getWritePointer(0);
    float* out1 = buffer.getWritePointer(1);
    const float* dry0 = dryBuf_.getReadPointer(0);
    const float* dry1 = dryBuf_.getReadPointer(1);
    const float* rev0 = revBuf_.getReadPointer(0);
    const float* rev1 = revBuf_.getReadPointer(1);
    const float sr = static_cast<float>(sampleRate_);
    const float tapeInc = 2.0f * kPi * 0.65f / sr;
    const float springInc = 2.0f * kPi * 2.7f / sr;
    int vizWrite = vizWrite_.load();

    for (int n = 0; n < numSamples; ++n)
    {
        float frame[2] { 0.0f, 0.0f };

        for (int ch = 0; ch < 2; ++ch)
        {
            const float* dry = ch == 0 ? dry0 : dry1;
            const float* rev = ch == 0 ? rev0 : rev1;
            float& z = (ch == 0) ? masterFilterZ_ : masterFilter2Z_;
            float& springLp = (ch == 0) ? springLpL_ : springLpR_;
            float& tapeLp = (ch == 0) ? tapeLpL_ : tapeLpR_;

            float x = dry[n] + rev[n] * reverbMix;
            z += (x - z) * filterCoef;
            x = std::tanh(z * driveK);

            if (tapeMix > 0.0001f && tapeSize_ > 8)
            {
                const float wow = std::sin(tapePhase_ + ch * 0.8f) * 0.0026f
                                + std::sin(tapePhase_ * 7.3f + ch * 1.3f) * 0.0006f;
                const double delay = juce::jlimit(2.0, static_cast<double>(tapeSize_ - 3),
                                                  (0.012 + wow) * sampleRate_);
                const int di = static_cast<int>(delay);
                const float frac = static_cast<float>(delay - di);
                const int r0 = (tapeWrite_ - di + tapeSize_) % tapeSize_;
                const int r1 = (r0 - 1 + tapeSize_) % tapeSize_;
                auto& ring = ch == 0 ? tapeL_ : tapeR_;
                const float read = ring[static_cast<size_t>(r0)]
                                 + (ring[static_cast<size_t>(r1)] - ring[static_cast<size_t>(r0)]) * frac;
                tapeLp += (read - tapeLp) * 0.30f;
                ring[static_cast<size_t>(tapeWrite_)] = x * 0.72f + tapeLp * 0.28f;
                const float wet = tapeLp * 0.90f + std::tanh(x * 1.5f) * 0.12f;
                x = x * (1.0f - tapeMix * 0.55f) + wet * tapeMix * 0.90f;
            }

            if (springMix > 0.0001f && springSize_ > 8)
            {
                const float wobble = std::sin(springPhase_ + ch * 1.1f) * 0.0030f;
                const double delay = juce::jlimit(2.0, static_cast<double>(springSize_ - 3),
                                                  (0.026 + ch * 0.003 + wobble) * sampleRate_);
                const int di = static_cast<int>(delay);
                const float frac = static_cast<float>(delay - di);
                const int r0 = (springWrite_ - di + springSize_) % springSize_;
                const int r1 = (r0 - 1 + springSize_) % springSize_;
                auto& ring = ch == 0 ? springL_ : springR_;
                const float read = ring[static_cast<size_t>(r0)]
                                 + (ring[static_cast<size_t>(r1)] - ring[static_cast<size_t>(r0)]) * frac;
                springLp += (read - springLp) * 0.42f;
                ring[static_cast<size_t>(springWrite_)] = x + springLp * 0.72f;
                x += springLp * springMix * 0.55f;
            }

            frame[ch] = x * master;
            if (ch == 0) out0[n] = frame[ch];
            else         out1[n] = frame[ch];
        }

        if (tapeMix > 0.0001f && tapeSize_ > 8)
        {
            tapeWrite_ = (tapeWrite_ + 1) % tapeSize_;
            tapePhase_ = std::fmod(tapePhase_ + tapeInc, 2.0f * kPi);
        }

        if (springMix > 0.0001f && springSize_ > 8)
        {
            springWrite_ = (springWrite_ + 1) % springSize_;
            springPhase_ = std::fmod(springPhase_ + springInc, 2.0f * kPi);
        }

        vizBuffer_[static_cast<size_t>(vizWrite)].store(0.5f * (frame[0] + frame[1]));
        vizWrite = (vizWrite + 1) % kVizSize;
    }
    vizWrite_.store(vizWrite);

    if (captureActive_.load() && captureBuffer_.getNumSamples() > 1)
    {
        const int len = captureBuffer_.getNumSamples();
        const int todo = juce::jmin(numSamples, len - capturePos_);
        if (todo > 0)
        {
            float* dst = captureBuffer_.getWritePointer(0);
            const float* l = buffer.getReadPointer(0);
            const float* r = buffer.getReadPointer(1);
            for (int n = 0; n < todo; ++n)
                dst[capturePos_ + n] = 0.5f * (l[n] + r[n]);

            capturePos_ += todo;
            if (capturePos_ >= len)
            {
                captureActive_.store(false);
                triggerAsyncUpdate();
            }
        }
    }
}

void AcnaMicrojamProcessor::getStateInformation(juce::MemoryBlock& destData)
{
    auto state = apvts.copyState();
    state.setProperty("samplePath", samplePath(), nullptr);
    for (int i = 0; i < kBanks; ++i)
    {
        const juce::SpinLock::ScopedLockType sl(sampleLock_);
        state.setProperty("bankPath" + juce::String(i), bankPaths_[static_cast<size_t>(i)], nullptr);
    }
    state.setProperty("sceneBars", sceneBars_.load(), nullptr);
    state.setProperty("sceneIndex", sceneIndex_, nullptr);
    state.setProperty("midiClockOut", midiClockOut_.load(), nullptr);
    state.setProperty("liveInput", liveInput_.load(), nullptr);
    for (int i = 0; i < 6; ++i)
        state.setProperty("macroCC" + juce::String(i), macroCC_[static_cast<size_t>(i)].load(), nullptr);

    juce::ValueTree tracksTree("TRACKS");
    for (int i = 0; i < kTracks; ++i)
    {
        const auto& tr = tracks_[static_cast<size_t>(i)];
        juce::ValueTree t("TRACK");
        t.setProperty("steps", static_cast<juce::int64>(tr.stepsMask.load()), nullptr);
        t.setProperty("length", tr.length.load(), nullptr);
        t.setProperty("algorithm", tr.algorithm.load(), nullptr);
        t.setProperty("clock", tr.clock.load(), nullptr);
        t.setProperty("phase", tr.phase.load(), nullptr);
        t.setProperty("ratchet", tr.ratchet.load(), nullptr);
        t.setProperty("density", tr.density.load(), nullptr);
        t.setProperty("mutation", tr.mutation.load(), nullptr);
        t.setProperty("probability", tr.probability.load(), nullptr);
        t.setProperty("timing", tr.timing.load(), nullptr);
        t.setProperty("sampleSource", tr.sampleSource.load(), nullptr);
        t.setProperty("wave", tr.wave.load(), nullptr);
        t.setProperty("attack", tr.attack.load(), nullptr);
        t.setProperty("decay", tr.decay.load(), nullptr);
        t.setProperty("sustain", tr.sustain.load(), nullptr);
        t.setProperty("release", tr.release.load(), nullptr);
        t.setProperty("hold", tr.hold.load(), nullptr);
        t.setProperty("cutoff", tr.cutoff.load(), nullptr);
        t.setProperty("detune", tr.detune.load(), nullptr);
        t.setProperty("grainPos", tr.grainPos.load(), nullptr);
        t.setProperty("grainSize", tr.grainSize.load(), nullptr);
        t.setProperty("grainDensity", tr.grainDensity.load(), nullptr);
        t.setProperty("grainPitch", tr.grainPitch.load(), nullptr);
        t.setProperty("grainReverse", tr.grainReverse.load(), nullptr);
        t.setProperty("grainJitter", tr.grainJitter.load(), nullptr);
        t.setProperty("grainSend", tr.grainSend.load(), nullptr);
        t.setProperty("grainLive", tr.grainLive.load(), nullptr);
        t.setProperty("drumPitch", tr.drumPitch.load(), nullptr);
        t.setProperty("drumDecay", tr.drumDecay.load(), nullptr);
        t.setProperty("drumTone", tr.drumTone.load(), nullptr);
        t.setProperty("drumNoise", tr.drumNoise.load(), nullptr);
        t.setProperty("mute", tr.mute.load(), nullptr);
        t.setProperty("solo", tr.solo.load(), nullptr);
        tracksTree.addChild(t, -1, nullptr);
    }
    state.addChild(tracksTree, -1, nullptr);

    juce::ValueTree scenesTree("SCENES");
    for (int i = 0; i < kScenes; ++i)
    {
        juce::ValueTree sc("SCENE");
        sc.setProperty("filled", scenes_[static_cast<size_t>(i)].filled, nullptr);
        sc.setProperty("chainOn", sceneChainOn_[static_cast<size_t>(i)].load(), nullptr);
        sc.setProperty("order", chainOrder_[i], nullptr);
        juce::ValueTree scTracks("TRACKS");
        for (int t = 0; t < kTracks; ++t)
        {
            const auto& s = scenes_[static_cast<size_t>(i)].tracks[static_cast<size_t>(t)];
            juce::ValueTree st("TRACK");
            st.setProperty("steps", static_cast<juce::int64>(s.steps), nullptr);
            st.setProperty("length", s.length, nullptr);
            st.setProperty("algorithm", s.algorithm, nullptr);
            st.setProperty("clock", s.clock, nullptr);
            st.setProperty("phase", s.phase, nullptr);
            st.setProperty("ratchet", s.ratchet, nullptr);
            st.setProperty("density", s.density, nullptr);
            st.setProperty("mutation", s.mutation, nullptr);
            st.setProperty("probability", s.probability, nullptr);
            st.setProperty("timing", s.timing, nullptr);
            st.setProperty("sampleSource", s.sampleSource, nullptr);
            st.setProperty("wave", s.wave, nullptr);
            st.setProperty("attack", s.attack, nullptr);
            st.setProperty("decay", s.decay, nullptr);
            st.setProperty("sustain", s.sustain, nullptr);
            st.setProperty("release", s.release, nullptr);
            st.setProperty("hold", s.hold, nullptr);
            st.setProperty("cutoff", s.cutoff, nullptr);
            st.setProperty("detune", s.detune, nullptr);
            st.setProperty("grainPos", s.grainPos, nullptr);
            st.setProperty("grainSize", s.grainSize, nullptr);
            st.setProperty("grainDensity", s.grainDensity, nullptr);
            st.setProperty("grainPitch", s.grainPitch, nullptr);
            st.setProperty("grainReverse", s.grainReverse, nullptr);
            st.setProperty("grainJitter", s.grainJitter, nullptr);
            st.setProperty("grainSend", s.grainSend, nullptr);
            st.setProperty("grainLive", s.grainLive, nullptr);
            st.setProperty("drumPitch", s.drumPitch, nullptr);
            st.setProperty("drumDecay", s.drumDecay, nullptr);
            st.setProperty("drumTone", s.drumTone, nullptr);
            st.setProperty("drumNoise", s.drumNoise, nullptr);
            st.setProperty("mute", s.mute, nullptr);
            scTracks.addChild(st, -1, nullptr);
        }
        sc.addChild(scTracks, -1, nullptr);
        scenesTree.addChild(sc, -1, nullptr);
    }
    state.addChild(scenesTree, -1, nullptr);

    juce::ValueTree macrosTree("MACROS");
    for (int i = 0; i < 6; ++i)
        macrosTree.setProperty("m" + juce::String(i), macros_[static_cast<size_t>(i)].load(), nullptr);
    state.addChild(macrosTree, -1, nullptr);

    juce::ValueTree songTree("SONG");
    songTree.setProperty("mode", songMode_.load(), nullptr);
    songTree.setProperty("count", songCount_.load(), nullptr);
    for (int i = 0; i < songCount_.load(); ++i)
    {
        juce::ValueTree entry("ENTRY");
        entry.setProperty("scene", songScene_[static_cast<size_t>(i)].load(), nullptr);
        entry.setProperty("bars", songBars_[static_cast<size_t>(i)].load(), nullptr);
        songTree.addChild(entry, -1, nullptr);
    }
    state.addChild(songTree, -1, nullptr);

    juce::ValueTree modsTree("MODS");
    for (int i = 0; i < kMods; ++i)
    {
        juce::ValueTree m("MOD");
        m.setProperty("source", mods_[static_cast<size_t>(i)].source.load(), nullptr);
        m.setProperty("dest", mods_[static_cast<size_t>(i)].dest.load(), nullptr);
        m.setProperty("rate", mods_[static_cast<size_t>(i)].rate.load(), nullptr);
        m.setProperty("depth", mods_[static_cast<size_t>(i)].depth.load(), nullptr);
        modsTree.addChild(m, -1, nullptr);
    }
    state.addChild(modsTree, -1, nullptr);

    if (auto xml = state.createXml())
        copyXmlToBinary(*xml, destData);
}

void AcnaMicrojamProcessor::setStateInformation(const void* data, int sizeInBytes)
{
    auto xml = getXmlFromBinary(data, sizeInBytes);
    if (xml == nullptr) return;

    auto state = juce::ValueTree::fromXml(*xml);
    if (!state.isValid()) return;

    apvts.replaceState(state);

    if (state.hasProperty("samplePath"))
    {
        const juce::String path = state.getProperty("samplePath").toString();
        if (path.isNotEmpty())
            loadSample(juce::File(path));
    }

    for (int i = 0; i < kBanks; ++i)
    {
        const juce::String path = state.getProperty("bankPath" + juce::String(i), {}).toString();
        if (path.isNotEmpty() && juce::File(path).existsAsFile())
            loadSampleToBank(juce::File(path), i);
    }

    midiClockOut_.store(static_cast<bool>(state.getProperty("midiClockOut", false)));
    liveInput_.store(static_cast<bool>(state.getProperty("liveInput", false)));
    for (int i = 0; i < 6; ++i)
        macroCC_[static_cast<size_t>(i)].store(juce::jlimit(-1, 127,
            static_cast<int>(state.getProperty("macroCC" + juce::String(i), -1))));

    sceneBars_.store(static_cast<int>(state.getProperty("sceneBars", 8)));
    sceneIndex_ = juce::jlimit(0, kScenes - 1, static_cast<int>(state.getProperty("sceneIndex", 0)));

    if (auto tracksTree = state.getChildWithName("TRACKS"); tracksTree.isValid())
    {
        for (int i = 0; i < juce::jmin(kTracks, tracksTree.getNumChildren()); ++i)
        {
            auto t = tracksTree.getChild(i);
            auto& tr = tracks_[static_cast<size_t>(i)];
            tr.stepsMask.store(static_cast<uint64_t>(static_cast<juce::int64>(t.getProperty("steps", 0))));
            tr.length.store(static_cast<int>(t.getProperty("length", 16)));
            tr.algorithm.store(static_cast<int>(t.getProperty("algorithm", 0)));
            tr.clock.store(static_cast<int>(t.getProperty("clock", 1)));
            tr.phase.store(static_cast<int>(t.getProperty("phase", 0)));
            tr.ratchet.store(static_cast<int>(t.getProperty("ratchet", 1)));
            tr.density.store(static_cast<float>(t.getProperty("density", 0.3)));
            tr.mutation.store(static_cast<float>(t.getProperty("mutation", 0.05)));
            tr.probability.store(static_cast<float>(t.getProperty("probability", 1.0)));
            tr.timing.store(static_cast<float>(t.getProperty("timing", 0.0)));
            tr.sampleSource.store(static_cast<int>(t.getProperty("sampleSource", 0)));
            tr.wave.store(static_cast<int>(t.getProperty("wave", 2)));
            tr.attack.store(static_cast<float>(t.getProperty("attack", 0.005)));
            tr.decay.store(static_cast<float>(t.getProperty("decay", 0.2)));
            tr.sustain.store(static_cast<float>(t.getProperty("sustain", 0.35)));
            tr.release.store(static_cast<float>(t.getProperty("release", 0.25)));
            tr.hold.store(static_cast<float>(t.getProperty("hold", 0.15)));
            tr.cutoff.store(static_cast<float>(t.getProperty("cutoff", 2200.0)));
            tr.detune.store(static_cast<float>(t.getProperty("detune", 8.0)));
            tr.grainPos.store(static_cast<float>(t.getProperty("grainPos", 0.5)));
            tr.grainSize.store(static_cast<float>(t.getProperty("grainSize", 0.08)));
            tr.grainDensity.store(static_cast<float>(t.getProperty("grainDensity", 0.6)));
            tr.grainPitch.store(static_cast<float>(t.getProperty("grainPitch", 0.0)));
            tr.grainReverse.store(static_cast<float>(t.getProperty("grainReverse", 0.2)));
            tr.grainJitter.store(static_cast<float>(t.getProperty("grainJitter", 0.1)));
            tr.grainSend.store(static_cast<float>(t.getProperty("grainSend", 0.0)));
            tr.grainLive.store(static_cast<bool>(t.getProperty("grainLive", false)));
            tr.drumPitch.store(static_cast<float>(t.getProperty("drumPitch", 0.0)));
            tr.drumDecay.store(static_cast<float>(t.getProperty("drumDecay", 1.0)));
            tr.drumTone.store(static_cast<float>(t.getProperty("drumTone", 1.0)));
            tr.drumNoise.store(static_cast<float>(t.getProperty("drumNoise", 1.0)));
            tr.mute.store(static_cast<bool>(t.getProperty("mute", false)));
            tr.solo.store(static_cast<bool>(t.getProperty("solo", false)));
        }
    }

    if (auto scenesTree = state.getChildWithName("SCENES"); scenesTree.isValid())
    {
        for (int i = 0; i < juce::jmin(kScenes, scenesTree.getNumChildren()); ++i)
        {
            auto sc = scenesTree.getChild(i);
            auto& scene = scenes_[static_cast<size_t>(i)];
            scene.filled = static_cast<bool>(sc.getProperty("filled", false));
            sceneChainOn_[static_cast<size_t>(i)].store(static_cast<bool>(sc.getProperty("chainOn", true)));
            chainOrder_[i] = static_cast<int>(sc.getProperty("order", i));
            if (auto scTracks = sc.getChildWithName("TRACKS"); scTracks.isValid())
            {
                for (int t = 0; t < juce::jmin(kTracks, scTracks.getNumChildren()); ++t)
                {
                    auto st = scTracks.getChild(t);
                    auto& s = scene.tracks[static_cast<size_t>(t)];
                    s.steps = static_cast<uint64_t>(static_cast<juce::int64>(st.getProperty("steps", 0)));
                    s.length = static_cast<int>(st.getProperty("length", 16));
                    s.algorithm = static_cast<int>(st.getProperty("algorithm", 0));
                    s.clock = static_cast<int>(st.getProperty("clock", 1));
                    s.phase = static_cast<int>(st.getProperty("phase", 0));
                    s.ratchet = static_cast<int>(st.getProperty("ratchet", 1));
                    s.density = static_cast<float>(st.getProperty("density", 0.3));
                    s.mutation = static_cast<float>(st.getProperty("mutation", 0.05));
                    s.probability = static_cast<float>(st.getProperty("probability", 1.0));
                    s.timing = static_cast<float>(st.getProperty("timing", 0.0));
                    s.sampleSource = static_cast<int>(st.getProperty("sampleSource", 0));
                    s.wave = static_cast<int>(st.getProperty("wave", 2));
                    s.attack = static_cast<float>(st.getProperty("attack", 0.005));
                    s.decay = static_cast<float>(st.getProperty("decay", 0.2));
                    s.sustain = static_cast<float>(st.getProperty("sustain", 0.35));
                    s.release = static_cast<float>(st.getProperty("release", 0.25));
                    s.hold = static_cast<float>(st.getProperty("hold", 0.15));
                    s.cutoff = static_cast<float>(st.getProperty("cutoff", 2200.0));
                    s.detune = static_cast<float>(st.getProperty("detune", 8.0));
                    s.grainPos = static_cast<float>(st.getProperty("grainPos", 0.5));
                    s.grainSize = static_cast<float>(st.getProperty("grainSize", 0.08));
                    s.grainDensity = static_cast<float>(st.getProperty("grainDensity", 0.6));
                    s.grainPitch = static_cast<float>(st.getProperty("grainPitch", 0.0));
                    s.grainReverse = static_cast<float>(st.getProperty("grainReverse", 0.2));
                    s.grainJitter = static_cast<float>(st.getProperty("grainJitter", 0.1));
                    s.grainSend = static_cast<float>(st.getProperty("grainSend", 0.0));
                    s.grainLive = static_cast<bool>(st.getProperty("grainLive", false));
                    s.drumPitch = static_cast<float>(st.getProperty("drumPitch", 0.0));
                    s.drumDecay = static_cast<float>(st.getProperty("drumDecay", 1.0));
                    s.drumTone = static_cast<float>(st.getProperty("drumTone", 1.0));
                    s.drumNoise = static_cast<float>(st.getProperty("drumNoise", 1.0));
                    s.mute = static_cast<bool>(st.getProperty("mute", false));
                }
            }
        }
    }

    if (auto macrosTree = state.getChildWithName("MACROS"); macrosTree.isValid())
    {
        for (int i = 0; i < 6; ++i)
            macros_[static_cast<size_t>(i)].store(static_cast<float>(macrosTree.getProperty("m" + juce::String(i), 0.0)));
    }

    if (auto songTree = state.getChildWithName("SONG"); songTree.isValid())
    {
        songMode_.store(static_cast<bool>(songTree.getProperty("mode", false)));
        const int count = juce::jlimit(0, kSongMax, static_cast<int>(songTree.getProperty("count", 0)));
        songCount_.store(count);
        for (int i = 0; i < juce::jmin(count, songTree.getNumChildren()); ++i)
        {
            auto entry = songTree.getChild(i);
            songScene_[static_cast<size_t>(i)].store(juce::jlimit(0, kScenes - 1,
                static_cast<int>(entry.getProperty("scene", 0))));
            songBars_[static_cast<size_t>(i)].store(juce::jlimit(1, 64,
                static_cast<int>(entry.getProperty("bars", 4))));
        }
        songStarted_.store(false);
    }

    if (auto modsTree = state.getChildWithName("MODS"); modsTree.isValid())
    {
        for (int i = 0; i < juce::jmin(kMods, modsTree.getNumChildren()); ++i)
        {
            auto m = modsTree.getChild(i);
            mods_[static_cast<size_t>(i)].source.store(juce::jlimit(0, 4, static_cast<int>(m.getProperty("source", 0))));
            mods_[static_cast<size_t>(i)].dest.store(juce::jlimit(0, kModDests - 1, static_cast<int>(m.getProperty("dest", 0))));
            mods_[static_cast<size_t>(i)].rate.store(juce::jlimit(0.01f, 8.0f, static_cast<float>(m.getProperty("rate", 0.25))));
            mods_[static_cast<size_t>(i)].depth.store(juce::jlimit(0.0f, 1.0f, static_cast<float>(m.getProperty("depth", 0.0))));
        }
    }
}

juce::AudioProcessorEditor* AcnaMicrojamProcessor::createEditor()
{
    return new AcnaMicrojamEditor(*this);
}

juce::AudioProcessor* JUCE_CALLTYPE createPluginFilter()
{
    return new AcnaMicrojamProcessor();
}
