#include "PluginEditor.h"
#include "AcnaBrand.h"
#include "AcnaBrandTheme.h"
#include <algorithm>

namespace
{
juce::Colour kBg      { 0xff0e0e0f };
juce::Colour kPanel   { 0xff1b1b1d };
juce::Colour kPanel2  { 0xff252525 };
juce::Colour kLine    { 0xff3a3a3d };
juce::Colour kText    { 0xfff5f5f3 };
juce::Colour kDim     { 0xffa7a7a2 };
juce::Colour kMint    { 0xffa3501e };
juce::Colour kAmber   { 0xffc98a2e };

void refreshBrandPalette()
{
    const auto& p = acna::brandtheme::palette();
    kBg = p.background;
    kPanel = p.surface;
    kPanel2 = p.surfaceAlt;
    kLine = p.border;
    kText = p.text;
    kDim = p.textMuted;
    kMint = p.accent;
    kAmber = p.warning;
}

struct MicrojamBrandThemeInit
{
    MicrojamBrandThemeInit()
    {
        acna::brandtheme::initProduct (acna::brandtheme::Product::Default);
        refreshBrandPalette();
        acna::brandtheme::addListener ([] { refreshBrandPalette(); });
    }
} microjamBrandThemeInit;

juce::Font smallFont(float h = 10.0f) { return juce::Font(juce::FontOptions(h)); }
}

MicrojamLookAndFeel::MicrojamLookAndFeel()
{
    refreshColours();
}

void MicrojamLookAndFeel::refreshColours()
{
    setColour(juce::ResizableWindow::backgroundColourId, kBg);
    setColour(juce::Slider::backgroundColourId, kPanel2);
    setColour(juce::Slider::trackColourId, kMint.withMultipliedBrightness(0.55f));
    setColour(juce::Slider::thumbColourId, kMint);
    setColour(juce::Slider::textBoxTextColourId, kText);
    setColour(juce::Slider::textBoxBackgroundColourId, kPanel2);
    setColour(juce::Slider::textBoxOutlineColourId, kLine);
    setColour(juce::Label::textColourId, kDim);
    setColour(juce::ComboBox::backgroundColourId, kPanel2);
    setColour(juce::ComboBox::outlineColourId, kLine);
    setColour(juce::ComboBox::textColourId, kText);
    setColour(juce::ComboBox::arrowColourId, kDim);
    setColour(juce::TextButton::buttonColourId, kPanel2);
    setColour(juce::TextButton::buttonOnColourId, kMint.withAlpha(0.35f));
    setColour(juce::TextButton::textColourOffId, kText);
    setColour(juce::TextButton::textColourOnId, kMint);
    setColour(juce::PopupMenu::backgroundColourId, kPanel2);
    setColour(juce::PopupMenu::textColourId, kText);
    setColour(juce::PopupMenu::highlightedBackgroundColourId, kMint.withAlpha(0.20f));
}

void StepButton::paint(juce::Graphics& g)
{
    auto r = getLocalBounds().toFloat().reduced(0.5f);
    juce::Colour c = on ? kMint.withMultipliedBrightness(0.9f) : kPanel2;
    if (dim)
        c = c.withMultipliedAlpha(0.28f);
    g.setColour(c);
    g.fillRoundedRectangle(r, 1.5f);
    if (on && !dim)
    {
        g.setColour(juce::Colours::white.withAlpha(0.10f));
        g.fillRoundedRectangle(r.reduced(2.0f), 1.0f);
    }
    if (playhead)
    {
        g.setColour(juce::Colours::white.withAlpha(0.85f));
        g.drawRoundedRectangle(r, 1.5f, 1.0f);
    }
}

void StepButton::mouseDown(const juce::MouseEvent&)
{
    processor.toggleStep(track, step);
    refresh();
}

void StepButton::refresh()
{
    const bool newOn = processor.getStep(track, step);
    const bool newPlayhead = processor.currentStep() == step;
    const bool newDim = step >= processor.track(track).length.load();
    if (newOn != on || newPlayhead != playhead || newDim != dim)
    {
        on = newOn;
        playhead = newPlayhead;
        dim = newDim;
        repaint();
    }
}

TrackRow::TrackRow(AcnaMicrojamProcessor& p, int i)
    : processor(p), index(i)
{
    for (int s = 0; s < 15; ++s)
        soundBox.addItem(
            juce::StringArray { "KICK","SUB","HAT","SHAKER","RIM","SNARE","BASS","STAB","PAD","BLIP","SYNTH","GRAIN","SAMPLE","TEXTURE","CLICK" }[s],
            s + 1);

    addAndMakeVisible(soundBox);
    soundAttach = std::make_unique<juce::AudioProcessorValueTreeState::ComboBoxAttachment>(
        processor.apvts, "t" + juce::String(index) + "_sound", soundBox);

    muteButton.setClickingTogglesState(true);
    soloButton.setClickingTogglesState(true);
    muteButton.setColour(juce::TextButton::buttonOnColourId, kAmber.withAlpha(0.6f));
    soloButton.setColour(juce::TextButton::buttonOnColourId, kMint.withAlpha(0.6f));
    muteButton.setButtonText("M");
    soloButton.setButtonText("S");
    muteButton.onClick = [this] { processor.track(index).mute.store(muteButton.getToggleState()); };
    soloButton.onClick = [this] { processor.track(index).solo.store(soloButton.getToggleState()); };
    addAndMakeVisible(muteButton);
    addAndMakeVisible(soloButton);

    for (int s = 0; s < AcnaMicrojamProcessor::kSteps; ++s)
    {
        steps[static_cast<size_t>(s)] = std::make_unique<StepButton>(processor, index, s);
        addAndMakeVisible(*steps[static_cast<size_t>(s)]);
    }

    setSize(1148, 26);
}

void TrackRow::paint(juce::Graphics& g)
{
    auto r = getLocalBounds();
    g.setColour(kPanel.withAlpha(0.55f));
    g.fillRoundedRectangle(r.toFloat(), 3.0f);

    g.setColour(kDim);
    g.setFont(smallFont(9.0f));
    g.drawText(juce::String(index + 1).paddedLeft('0', 2), 6, 0, 18, getHeight(),
               juce::Justification::centredLeft);
}

void TrackRow::resized()
{
    auto r = getLocalBounds().reduced(2);
    soundBox.setBounds(24, r.getY(), 120, r.getHeight());
    muteButton.setBounds(150, r.getY(), 22, r.getHeight());
    soloButton.setBounds(176, r.getY(), 22, r.getHeight());

    const int startX = 204;
    const int available = getWidth() - startX - 6;
    const int cell = juce::jmax(12, available / AcnaMicrojamProcessor::kSteps);
    for (int s = 0; s < AcnaMicrojamProcessor::kSteps; ++s)
    {
        steps[static_cast<size_t>(s)]->setBounds(startX + s * cell, r.getY(), cell - 2, r.getHeight());
    }
}

void TrackRow::refresh()
{
    const auto& tr = processor.track(index);
    muteButton.setToggleState(tr.mute.load(), juce::dontSendNotification);
    soloButton.setToggleState(tr.solo.load(), juce::dontSendNotification);
    for (auto& s : steps)
        if (s) s->refresh();
}

SongPanel::SongPanel(AcnaMicrojamProcessor& p)
    : processor(p)
{
    for (int i = 0; i < AcnaMicrojamProcessor::kSongMax; ++i)
    {
        auto& sc = sceneBoxes[static_cast<size_t>(i)];
        for (int j = 0; j < AcnaMicrojamProcessor::kScenes; ++j)
            sc.addItem(juce::String::charToString(static_cast<juce::juce_wchar>('A' + j)), j + 1);
        sc.onChange = [this, i]
        {
            if (i >= processor.songCount()) return;
            const int bars = barBoxes[static_cast<size_t>(i)].getSelectedId() > 0
                           ? barBoxes[static_cast<size_t>(i)].getSelectedId() : 4;
            processor.setSongEntry(i, sceneBoxes[static_cast<size_t>(i)].getSelectedId() - 1, bars);
        };
        addAndMakeVisible(sc);

        auto& bb = barBoxes[static_cast<size_t>(i)];
        bb.addItem("1 BAR", 1);
        bb.addItem("2 BARS", 2);
        bb.addItem("4 BARS", 4);
        bb.addItem("8 BARS", 8);
        bb.addItem("16 BARS", 16);
        bb.onChange = [this, i]
        {
            if (i >= processor.songCount()) return;
            const int scene = juce::jmax(0, sceneBoxes[static_cast<size_t>(i)].getSelectedId() - 1);
            processor.setSongEntry(i, scene, barBoxes[static_cast<size_t>(i)].getSelectedId());
        };
        addAndMakeVisible(bb);

        auto up = std::make_unique<juce::TextButton>("^");
        up->onClick = [this, i] { if (i > 0) swapRows(i, i - 1); };
        addAndMakeVisible(*up);
        upButtons[static_cast<size_t>(i)] = std::move(up);

        auto down = std::make_unique<juce::TextButton>("v");
        down->onClick = [this, i] { if (i < processor.songCount() - 1) swapRows(i, i + 1); };
        addAndMakeVisible(*down);
        downButtons[static_cast<size_t>(i)] = std::move(down);

        auto rem = std::make_unique<juce::TextButton>("X");
        rem->onClick = [this, i] { processor.removeSongEntry(i); refreshRows(); };
        addAndMakeVisible(*rem);
        removeButtons[static_cast<size_t>(i)] = std::move(rem);
    }

    addButton.onClick = [this]
    {
        const int count = processor.songCount();
        const int scene = count > 0 ? processor.songSceneAt(count - 1) : processor.sceneIndex();
        processor.addSongEntry(scene, 4);
        refreshRows();
    };
    addAndMakeVisible(addButton);

    followButton.setClickingTogglesState(true);
    followButton.setToggleState(processor.songMode(), juce::dontSendNotification);
    followButton.onClick = [this] { processor.setSongMode(followButton.getToggleState()); };
    addAndMakeVisible(followButton);

    closeButton.onClick = [this] { setVisible(false); };
    addAndMakeVisible(closeButton);

    refreshRows();
    startTimerHz(10);
}

void SongPanel::paint(juce::Graphics& g)
{
    g.setColour(kBg.withAlpha(0.97f));
    g.fillRoundedRectangle(getLocalBounds().toFloat(), 5.0f);
    g.setColour(kMint.withAlpha(0.55f));
    g.drawRoundedRectangle(getLocalBounds().toFloat().reduced(0.5f), 5.0f, 1.0f);

    g.setColour(kMint);
    g.setFont(smallFont(10.0f));
    g.drawText("SONG SECTIONS", 16, 10, 220, 18, juce::Justification::centredLeft);

    g.setColour(kDim);
    g.setFont(smallFont(8.0f));
    g.drawText("SCENE", 32, 30, 70, 12, juce::Justification::centredLeft);
    g.drawText("LENGTH", 108, 30, 78, 12, juce::Justification::centredLeft);
    g.drawText("FOLLOW = SONG MODE, CHAIN IS SUPPRESSED", 16, getHeight() - 20, 390, 12,
               juce::Justification::centredLeft);

    const int current = processor.songCurrentIndex();
    if (followButton.getToggleState() && processor.songMode() && current >= 0 && current < processor.songCount())
    {
        g.setColour(kMint.withAlpha(0.10f));
        g.fillRoundedRectangle(24.0f, 44.0f + current * 27.0f, static_cast<float>(getWidth() - 48), 24.0f, 3.0f);
    }

    g.setColour(kDim);
    g.setFont(smallFont(9.0f));
    for (int i = 0; i < AcnaMicrojamProcessor::kSongMax; ++i)
        g.drawText(juce::String(i + 1), 12, 44 + i * 27, 18, 22, juce::Justification::centred);
}

void SongPanel::resized()
{
    for (int i = 0; i < AcnaMicrojamProcessor::kSongMax; ++i)
    {
        const int y = 44 + i * 27;
        sceneBoxes[static_cast<size_t>(i)].setBounds(32, y, 70, 22);
        barBoxes[static_cast<size_t>(i)].setBounds(108, y, 78, 22);
        upButtons[static_cast<size_t>(i)]->setBounds(194, y, 30, 22);
        downButtons[static_cast<size_t>(i)]->setBounds(228, y, 30, 22);
        removeButtons[static_cast<size_t>(i)]->setBounds(262, y, 34, 22);
    }

    const int y = 44 + AcnaMicrojamProcessor::kSongMax * 27 + 6;
    addButton.setBounds(32, y, 104, 24);
    followButton.setBounds(144, y, 80, 24);
    closeButton.setBounds(322, y, 84, 24);
}

void SongPanel::timerCallback()
{
    refreshRows();
    if (followButton.getToggleState() && processor.songMode())
        repaint();
}

void SongPanel::refreshRows()
{
    const int count = processor.songCount();

    for (int i = 0; i < AcnaMicrojamProcessor::kSongMax; ++i)
    {
        const bool active = i < count;
        sceneBoxes[static_cast<size_t>(i)].setEnabled(active);
        barBoxes[static_cast<size_t>(i)].setEnabled(active);
        upButtons[static_cast<size_t>(i)]->setEnabled(active && i > 0);
        downButtons[static_cast<size_t>(i)]->setEnabled(active && i < count - 1);
        removeButtons[static_cast<size_t>(i)]->setEnabled(active);
    }

    followButton.setToggleState(processor.songMode(), juce::dontSendNotification);
    syncSelections();
}

void SongPanel::syncSelections()
{
    const int count = processor.songCount();
    for (int i = 0; i < AcnaMicrojamProcessor::kSongMax; ++i)
    {
        auto& sc = sceneBoxes[static_cast<size_t>(i)];
        auto& bb = barBoxes[static_cast<size_t>(i)];
        if (i < count)
        {
            const int s = processor.songSceneAt(i);
            const int b = processor.songBarsAt(i);
            if (sc.getSelectedId() != s + 1) sc.setSelectedId(s + 1, juce::dontSendNotification);
            if (bb.getSelectedId() != b) bb.setSelectedId(b, juce::dontSendNotification);
        }
        else
        {
            if (sc.getSelectedId() != 0) sc.setSelectedId(0, juce::dontSendNotification);
            if (bb.getSelectedId() != 0) bb.setSelectedId(0, juce::dontSendNotification);
        }
    }
}

void SongPanel::swapRows(int a, int b)
{
    const int sa = processor.songSceneAt(a), sb = processor.songSceneAt(b);
    const int ba = processor.songBarsAt(a), bb = processor.songBarsAt(b);
    processor.setSongEntry(a, sb, bb);
    processor.setSongEntry(b, sa, ba);
    syncSelections();
}

ModPanel::ModPanel(AcnaMicrojamProcessor& p)
    : processor(p)
{
    static const char* sourceNames[] = { "LFO SINE", "LFO TRI", "S&H", "WALK", "TIDE" };
    static const char* destNames[] = {
        "PROBABILITY", "GRAIN SIZE", "GRAIN POS", "GRAIN PITCH", "GRAIN DENS",
        "TIMING", "PAN", "DELAY SEND", "REVERB SEND", "FILTER", "DELAY FB",
        "DRIVE", "MUTATION"
    };

    for (int i = 0; i < AcnaMicrojamProcessor::kMods; ++i)
    {
        auto& src = sourceBoxes[static_cast<size_t>(i)];
        for (int j = 0; j < 5; ++j)
            src.addItem(sourceNames[j], j + 1);
        src.onChange = [this, i]
        {
            processor.setModSource(i, sourceBoxes[static_cast<size_t>(i)].getSelectedId() - 1);
        };
        addAndMakeVisible(src);

        auto& dest = destBoxes[static_cast<size_t>(i)];
        for (int j = 0; j < AcnaMicrojamProcessor::kModDests; ++j)
            dest.addItem(destNames[j], j + 1);
        dest.onChange = [this, i]
        {
            processor.setModDest(i, destBoxes[static_cast<size_t>(i)].getSelectedId() - 1);
        };
        addAndMakeVisible(dest);

        auto rate = std::make_unique<juce::Slider>();
        rate->setSliderStyle(juce::Slider::LinearHorizontal);
        rate->setTextBoxStyle(juce::Slider::TextBoxRight, false, 42, 18);
        rate->setRange(0.01, 8.0, 0.01);
        rate->setSkewFactorFromMidPoint(0.5);
        rate->onValueChange = [this, i, ptr = rate.get()]
        {
            processor.setModRate(i, static_cast<float>(ptr->getValue()));
        };
        addAndMakeVisible(*rate);
        rateSliders[static_cast<size_t>(i)] = std::move(rate);

        auto depth = std::make_unique<juce::Slider>();
        depth->setSliderStyle(juce::Slider::LinearHorizontal);
        depth->setTextBoxStyle(juce::Slider::TextBoxRight, false, 36, 18);
        depth->setRange(0.0, 1.0, 0.01);
        depth->onValueChange = [this, i, ptr = depth.get()]
        {
            processor.setModDepth(i, static_cast<float>(ptr->getValue()));
        };
        addAndMakeVisible(*depth);
        depthSliders[static_cast<size_t>(i)] = std::move(depth);
    }

    closeButton.onClick = [this] { setVisible(false); };
    addAndMakeVisible(closeButton);

    syncControls();
    startTimerHz(15);
}

void ModPanel::paint(juce::Graphics& g)
{
    g.setColour(kBg.withAlpha(0.97f));
    g.fillRoundedRectangle(getLocalBounds().toFloat(), 5.0f);
    g.setColour(kMint.withAlpha(0.55f));
    g.drawRoundedRectangle(getLocalBounds().toFloat().reduced(0.5f), 5.0f, 1.0f);

    g.setColour(kMint);
    g.setFont(smallFont(10.0f));
    g.drawText("MODULATION MATRIX", 16, 10, 240, 18, juce::Justification::centredLeft);

    g.setColour(kDim);
    g.setFont(smallFont(8.0f));
    g.drawText("SOURCE", 16, 34, 110, 12, juce::Justification::centredLeft);
    g.drawText("RATE HZ", 136, 34, 104, 12, juce::Justification::centredLeft);
    g.drawText("DEPTH", 248, 34, 104, 12, juce::Justification::centredLeft);
    g.drawText("DESTINATION", 360, 34, 140, 12, juce::Justification::centredLeft);
    g.drawText("LIVE", 508, 34, 40, 12, juce::Justification::centredLeft);

    for (int i = 0; i < AcnaMicrojamProcessor::kMods; ++i)
    {
        const int y = 50 + i * 44;
        g.setColour(kPanel2);
        g.fillRoundedRectangle(8.0f, static_cast<float>(y - 4), static_cast<float>(getWidth() - 16), 34.0f, 2.0f);

        const float v = juce::jlimit(-1.0f, 1.0f, processor.modValue(i));
        const float mid = static_cast<float>(y + 9);
        const float half = 14.0f;
        g.setColour(kLine);
        g.fillRect(508.0f, mid, 40.0f, 8.0f);
        g.setColour(kMint.withAlpha(0.8f));
        if (v >= 0.0f)
            g.fillRect(528.0f, mid, v * half, 8.0f);
        else
            g.fillRect(528.0f + v * half, mid, -v * half, 8.0f);
        g.setColour(juce::Colours::white.withAlpha(0.35f));
        g.fillRect(527.0f, mid - 1.0f, 1.0f, 10.0f);
    }

    g.setColour(kDim);
    g.setFont(smallFont(8.0f));
    g.drawText("RATE 0.01-8 Hz · DEPTH 0-1 · LIVE SHOWS BIPOLAR OUTPUT", 16, getHeight() - 26, 420, 12,
               juce::Justification::centredLeft);
}

void ModPanel::resized()
{
    for (int i = 0; i < AcnaMicrojamProcessor::kMods; ++i)
    {
        const int y = 48 + i * 44;
        sourceBoxes[static_cast<size_t>(i)].setBounds(16, y, 112, 24);
        rateSliders[static_cast<size_t>(i)]->setBounds(136, y, 104, 24);
        depthSliders[static_cast<size_t>(i)]->setBounds(248, y, 104, 24);
        destBoxes[static_cast<size_t>(i)].setBounds(360, y, 140, 24);
    }

    closeButton.setBounds(460, getHeight() - 34, 84, 24);
}

void ModPanel::timerCallback()
{
    syncControls();
    repaint();
}

void ModPanel::syncControls()
{
    for (int i = 0; i < AcnaMicrojamProcessor::kMods; ++i)
    {
        auto& src = sourceBoxes[static_cast<size_t>(i)];
        auto& dest = destBoxes[static_cast<size_t>(i)];
        auto& rate = *rateSliders[static_cast<size_t>(i)];
        auto& depth = *depthSliders[static_cast<size_t>(i)];

        if (src.getSelectedId() != processor.modSource(i) + 1)
            src.setSelectedId(processor.modSource(i) + 1, juce::dontSendNotification);
        if (dest.getSelectedId() != processor.modDest(i) + 1)
            dest.setSelectedId(processor.modDest(i) + 1, juce::dontSendNotification);
        if (std::abs(rate.getValue() - processor.modRate(i)) > 0.005)
            rate.setValue(processor.modRate(i), juce::dontSendNotification);
        if (std::abs(depth.getValue() - processor.modDepth(i)) > 0.005)
            depth.setValue(processor.modDepth(i), juce::dontSendNotification);
    }
}

MidPanel::MidPanel(AcnaMicrojamProcessor& p)
    : processor(p)
{
    static const char* macroNames[] = { "FREEZE", "THROW", "SCATTER", "TIDE", "ERODE", "BLOOM" };
    juce::ignoreUnused(macroNames);

    clockButton.setClickingTogglesState(true);
    clockButton.setToggleState(processor.midiClockOut(), juce::dontSendNotification);
    clockButton.onClick = [this] { processor.setMidiClockOut(clockButton.getToggleState()); };
    addAndMakeVisible(clockButton);

    for (int i = 0; i < 6; ++i)
    {
        auto learn = std::make_unique<juce::TextButton>("LEARN");
        learn->onClick = [this, i] { processor.startMidiLearn(i); };
        addAndMakeVisible(*learn);
        learnButtons[static_cast<size_t>(i)] = std::move(learn);

        auto clear = std::make_unique<juce::TextButton>("CLEAR");
        clear->onClick = [this, i] { processor.setMacroCC(i, -1); };
        addAndMakeVisible(*clear);
        clearButtons[static_cast<size_t>(i)] = std::move(clear);
    }

    closeButton.onClick = [this] { setVisible(false); };
    addAndMakeVisible(closeButton);
    startTimerHz(12);
}

void MidPanel::paint(juce::Graphics& g)
{
    static const char* macroNames[] = { "FREEZE", "THROW", "SCATTER", "TIDE", "ERODE", "BLOOM" };

    g.setColour(kBg.withAlpha(0.97f));
    g.fillRoundedRectangle(getLocalBounds().toFloat(), 5.0f);
    g.setColour(kMint.withAlpha(0.55f));
    g.drawRoundedRectangle(getLocalBounds().toFloat().reduced(0.5f), 5.0f, 1.0f);

    g.setColour(kMint);
    g.setFont(smallFont(10.0f));
    g.drawText("MIDI · CLOCK OUT · MACRO LEARN", 16, 10, 360, 18, juce::Justification::centredLeft);

    g.setColour(kDim);
    g.setFont(smallFont(8.0f));
    g.drawText("Click LEARN then move a hardware CC. Mapped CCs drive the macro directly.", 16, 32, 470, 12,
               juce::Justification::centredLeft);
    g.drawText("INPUT LEVEL", 16, 62, 90, 12, juce::Justification::centredLeft);

    const float in = juce::jlimit(0.0f, 1.0f, processor.inputLevel());
    g.setColour(kLine);
    g.fillRect(110.0f, 64.0f, 220.0f, 8.0f);
    g.setColour(in > 0.9f ? kAmber : kMint);
    g.fillRect(110.0f, 64.0f, 220.0f * in, 8.0f);

    for (int i = 0; i < 6; ++i)
    {
        const int y = 88 + i * 36;
        g.setColour(kPanel2);
        g.fillRoundedRectangle(8.0f, static_cast<float>(y - 4), static_cast<float>(getWidth() - 16), 30.0f, 2.0f);

        g.setColour(kText);
        g.setFont(smallFont(9.0f));
        g.drawText(macroNames[i], 20, y, 100, 22, juce::Justification::centredLeft);

        const int cc = processor.macroCC(i);
        const bool learning = processor.midiLearnTarget() == i;
        g.setColour(learning ? kAmber : kDim);
        g.drawText(learning ? "LEARN…" : (cc < 0 ? "CC --" : "CC " + juce::String(cc)),
                   124, y, 120, 22, juce::Justification::centredLeft);

        g.setColour(kMint);
        const float value = processor.macroValue(i);
        g.fillRect(252.0f, static_cast<float>(y + 7), 100.0f * value, 8.0f);
    }

    g.setColour(kDim);
    g.setFont(smallFont(8.0f));
    g.drawText("MIDI CLOCK: 24 PPQN, START/STOP SENT FROM TRANSPORT", 16, getHeight() - 30, 420, 12,
               juce::Justification::centredLeft);
}

void MidPanel::resized()
{
    clockButton.setBounds(360, 8, 110, 24);
    for (int i = 0; i < 6; ++i)
    {
        const int y = 84 + i * 36;
        learnButtons[static_cast<size_t>(i)]->setBounds(360, y, 64, 24);
        clearButtons[static_cast<size_t>(i)]->setBounds(432, y, 64, 24);
    }
    closeButton.setBounds(412, getHeight() - 38, 84, 24);
}

void MidPanel::timerCallback()
{
    clockButton.setToggleState(processor.midiClockOut(), juce::dontSendNotification);
    repaint();
}

VisualPanel::VisualPanel(AcnaMicrojamProcessor& p)
    : processor(p)
{
    closeButton.onClick = [this] { setVisible(false); };
    addAndMakeVisible(closeButton);
    particles.reserve(256);
    startTimerHz(30);
}

void VisualPanel::paint(juce::Graphics& g)
{
    g.setColour(kBg.withAlpha(0.98f));
    g.fillRoundedRectangle(getLocalBounds().toFloat(), 5.0f);
    g.setColour(kMint.withAlpha(0.55f));
    g.drawRoundedRectangle(getLocalBounds().toFloat().reduced(0.5f), 5.0f, 1.0f);

    g.setColour(kMint);
    g.setFont(smallFont(10.0f));
    g.drawText("SPECTRUM · GRAIN FIELD · SYSTEM LOG", 16, 10, 420, 18, juce::Justification::centredLeft);

    const int sw = getWidth() - 32;
    const int sy = 38;
    const int sh = 150;

    g.setColour(kPanel2);
    g.fillRoundedRectangle(16.0f, static_cast<float>(sy), static_cast<float>(sw), static_cast<float>(sh), 3.0f);
    g.setColour(kLine);
    for (int i = 1; i < 4; ++i)
        g.drawHorizontalLine(sy + i * sh / 4, 16.0f, static_cast<float>(16 + sw));
    for (int i = 1; i < 8; ++i)
        g.drawVerticalLine(16 + i * sw / 8, static_cast<float>(sy), static_cast<float>(sy + sh));

    std::array<float, AcnaMicrojamProcessor::kVizSize * 2> fftData {};
    processor.readVisual(fftData.data(), AcnaMicrojamProcessor::kVizSize);
    window.multiplyWithWindowingTable(fftData.data(), AcnaMicrojamProcessor::kVizSize);
    fft.performFrequencyOnlyForwardTransform(fftData.data());

    const int bars = 72;
    for (int i = 0; i < bars; ++i)
    {
        const float norm = static_cast<float>(i) / static_cast<float>(bars);
        const int bin = juce::jlimit(1, AcnaMicrojamProcessor::kVizSize / 2 - 1,
            static_cast<int>(std::pow(norm, 2.2f) * (AcnaMicrojamProcessor::kVizSize / 2 - 1)) + 1);
        const float mag = fftData[static_cast<size_t>(bin)];
        const float db = juce::Decibels::gainToDecibels(mag, -96.0f);
        const float h = juce::jlimit(0.0f, 1.0f, (db + 96.0f) / 96.0f) * (sh - 12);
        const float x = 18.0f + norm * (sw - 6);
        g.setColour(kMint.withAlpha(0.35f + 0.55f * (h / (sh - 12))));
        g.fillRect(x, sy + sh - 6 - h, (sw - 8.0f) / bars, h);
    }

    const int gy = 196;
    const int gh = 84;
    g.setColour(kPanel2);
    g.fillRoundedRectangle(16.0f, static_cast<float>(gy), static_cast<float>(sw), static_cast<float>(gh), 3.0f);
    g.setColour(kLine);
    for (int i = 1; i < AcnaMicrojamProcessor::kTracks; ++i)
        g.drawHorizontalLine(gy + i * gh / AcnaMicrojamProcessor::kTracks, 16.0f, static_cast<float>(16 + sw));

    for (const auto& p : particles)
    {
        g.setColour(kMint.withAlpha(juce::jlimit(0.0f, 0.8f, p.life)));
        const float r = 1.5f + 2.5f * p.life;
        g.fillEllipse(p.x, p.y, r, r);
    }

    g.setColour(kDim);
    g.setFont(smallFont(8.0f));
    g.drawText("GRAINS", 18, gy + 2, 60, 10, juce::Justification::centredLeft);

    const int ly = 288;
    g.setColour(kMint);
    g.setFont(smallFont(9.0f));
    g.drawText("SYSTEM LOG", 16, ly, 140, 14, juce::Justification::centredLeft);

    g.setColour(kDim);
    g.setFont(smallFont(8.0f));
    const int lines = juce::jmin(8, processor.logTotal());
    for (int i = 0; i < lines; ++i)
        g.drawText(juce::String(i + 1).paddedLeft('0', 2) + "  " + processor.logLineAgo(lines - 1 - i),
                   16, ly + 16 + i * 14, getWidth() - 32, 12, juce::Justification::centredLeft);
}

void VisualPanel::resized()
{
    closeButton.setBounds(getWidth() - 100, getHeight() - 34, 84, 24);
}

void VisualPanel::timerCallback()
{
    for (int t = 0; t < AcnaMicrojamProcessor::kTracks; ++t)
    {
        const int now = processor.grainCounter(t);
        const int delta = juce::jlimit(0, 3, now - lastGrain[static_cast<size_t>(t)]);
        lastGrain[static_cast<size_t>(t)] = now;

        for (int k = 0; k < delta; ++k)
        {
            Particle p;
            p.x = 20.0f + static_cast<float>(juce::Random::getSystemRandom().nextFloat())
                        * static_cast<float>(juce::jmax(10, getWidth() - 40));
            p.y = 198.0f + (t + 0.25f + 0.5f * juce::Random::getSystemRandom().nextFloat())
                        * 84.0f / AcnaMicrojamProcessor::kTracks;
            p.vx = (juce::Random::getSystemRandom().nextFloat() - 0.5f) * 1.6f;
            p.vy = -0.4f - juce::Random::getSystemRandom().nextFloat() * 0.8f;
            p.life = 1.0f;
            p.track = t;
            particles.push_back(p);
        }
    }

    for (auto& p : particles)
    {
        p.x += p.vx;
        p.y += p.vy;
        p.life -= 0.028f;
    }
    particles.erase(std::remove_if(particles.begin(), particles.end(),
        [](const Particle& p) { return p.life <= 0.0f; }), particles.end());

    if (particles.size() > 220)
        particles.erase(particles.begin(), particles.begin() + static_cast<long>(particles.size() - 220));

    repaint();
}

AcnaMicrojamEditor::AcnaMicrojamEditor(AcnaMicrojamProcessor& p)
    : juce::AudioProcessorEditor(&p), processor(p)
{
    setLookAndFeel(&laf);
    setOpaque(true);

    titleLabel.setText("ACNA MICROJAM", juce::dontSendNotification);
    titleLabel.setFont(juce::Font(juce::FontOptions(18.0f, juce::Font::bold)));
    titleLabel.setColour(juce::Label::textColourId, kText);
    addAndMakeVisible(titleLabel);

    playButton.setClickingTogglesState(false);
    playButton.onClick = [this] { processor.togglePlay(); playButton.setButtonText(processor.isPlaying() ? "STOP" : "PLAY"); };
    addAndMakeVisible(playButton);

    bpmLabel.setText("BPM", juce::dontSendNotification);
    bpmLabel.setFont(smallFont(9.0f));
    addAndMakeVisible(bpmLabel);
    bpmSlider.setSliderStyle(juce::Slider::LinearHorizontal);
    bpmSlider.setTextBoxStyle(juce::Slider::TextBoxRight, false, 44, 18);
    addAndMakeVisible(bpmSlider);
    bpmAttach = std::make_unique<juce::AudioProcessorValueTreeState::SliderAttachment>(processor.apvts, "bpm", bpmSlider);

    masterLabel.setText("MASTER", juce::dontSendNotification);
    masterLabel.setFont(smallFont(9.0f));
    addAndMakeVisible(masterLabel);
    masterSlider.setSliderStyle(juce::Slider::LinearHorizontal);
    masterSlider.setTextBoxStyle(juce::Slider::TextBoxRight, false, 44, 18);
    addAndMakeVisible(masterSlider);
    masterAttach = std::make_unique<juce::AudioProcessorValueTreeState::SliderAttachment>(processor.apvts, "master", masterSlider);

    for (int i = 0; i < AcnaMicrojamProcessor::kTracks; ++i)
    {
        auto row = std::make_unique<TrackRow>(processor, i);
        addAndMakeVisible(*row);
        rows.push_back(std::move(row));
    }

    trackSelect.addItem("TRACK 1", 1);
    for (int i = 1; i < AcnaMicrojamProcessor::kTracks; ++i)
        trackSelect.addItem("TRACK " + juce::String(i + 1), i + 1);
    trackSelect.setSelectedId(1, juce::dontSendNotification);
    trackSelect.onChange = [this]
    {
        selectedTrack = juce::jlimit(0, AcnaMicrojamProcessor::kTracks - 1, trackSelect.getSelectedId() - 1);
        buildTrackPanel();
    };

    waveBox.addItem("SINE", 1);
    waveBox.addItem("TRIANGLE", 2);
    waveBox.addItem("SAW", 3);
    waveBox.addItem("SQUARE", 4);
    waveBox.addItem("NOISE", 5);
    waveBox.onChange = [this]
    {
        if (selectedTrack >= 0)
            processor.track(selectedTrack).wave.store(waveBox.getSelectedId() - 1);
    };

    static const char* algNames[] = { "EUCLID", "STOCHASTIC", "MARKOV", "WAVE", "SPARSE", "DRIFT", "TURING", "CA", "POISSON" };
    for (int i = 0; i < 9; ++i)
        algorithmBox.addItem(algNames[i], i + 1);
    algorithmBox.onChange = [this]
    {
        if (selectedTrack < 0) return;
        processor.track(selectedTrack).algorithm.store(algorithmBox.getSelectedId() - 1);
        processor.regenerateTrack(selectedTrack);
    };

    grainSourceBox.addItem("SAMPLE", 1);
    grainSourceBox.addItem("LIVE", 2);
    grainSourceBox.setSelectedId(1, juce::dontSendNotification);
    grainSourceBox.onChange = [this]
    {
        if (selectedTrack >= 0)
            processor.track(selectedTrack).grainLive.store(grainSourceBox.getSelectedId() == 2);
    };

    sampleSourceBox.addItem("A", 1);
    sampleSourceBox.addItem("B", 2);
    sampleSourceBox.addItem("C", 3);
    sampleSourceBox.addItem("D", 4);
    sampleSourceBox.setSelectedId(1, juce::dontSendNotification);
    sampleSourceBox.onChange = [this]
    {
        if (selectedTrack >= 0)
            processor.track(selectedTrack).sampleSource.store(
                juce::jlimit(0, AcnaMicrojamProcessor::kBanks - 1, sampleSourceBox.getSelectedId() - 1));
    };

    resampleButton.onClick = [this]
    {
        if (selectedTrack >= 0)
        {
            processor.track(selectedTrack).sampleSource.store(1);
            sampleSourceBox.setSelectedId(2, juce::dontSendNotification);
        }
        processor.requestResample(4);
    };

    regenButton.onClick = [this] { if (selectedTrack >= 0) processor.regenerateTrack(selectedTrack); };
    mutateButton.onClick = [this] { if (selectedTrack >= 0) processor.mutateTrack(selectedTrack); };

    for (int i = 0; i < AcnaMicrojamProcessor::kScenes; ++i)
    {
        auto b = std::make_unique<juce::TextButton>(juce::String::charToString(static_cast<juce::juce_wchar>('A' + i)));
        b->setClickingTogglesState(false);
        b->onClick = [this, i]
        {
            const auto mods = juce::ModifierKeys::getCurrentModifiers();
            if (mods.isCtrlDown())
                processor.setChainOn(i, !processor.getChainOn(i));
            else if (mods.isShiftDown())
                processor.storeScene(i);
            else
                processor.recallScene(i);
            syncSceneButtons();
        };
        addAndMakeVisible(*b);
        sceneButtons[static_cast<size_t>(i)] = std::move(b);
    }

    chainButton.setClickingTogglesState(true);
    chainButton.setToggleState(processor.chainEnabled(), juce::dontSendNotification);
    chainButton.onClick = [this] { processor.setChainEnabled(chainButton.getToggleState()); };
    addAndMakeVisible(chainButton);

    sceneBarsBox.addItem("1 BAR", 1);
    sceneBarsBox.addItem("2 BARS", 2);
    sceneBarsBox.addItem("4 BARS", 4);
    sceneBarsBox.addItem("8 BARS", 8);
    sceneBarsBox.addItem("16 BARS", 16);
    sceneBarsBox.setSelectedId(processor.sceneBars(), juce::dontSendNotification);
    sceneBarsBox.onChange = [this] { processor.setSceneBars(sceneBarsBox.getSelectedId()); };
    addAndMakeVisible(sceneBarsBox);

    songButton.setClickingTogglesState(true);
    songButton.onClick = [this]
    {
        const bool on = songButton.getToggleState();
        songPanel.setVisible(on);
        if (on)
        {
            modPanel.setVisible(false);
            midiPanel.setVisible(false);
            visPanel.setVisible(false);
            modButton.setToggleState(false, juce::dontSendNotification);
            midiButton.setToggleState(false, juce::dontSendNotification);
            visButton.setToggleState(false, juce::dontSendNotification);
            songPanel.toFront(true);
        }
    };
    addAndMakeVisible(songButton);
    addChildComponent(songPanel);
    songPanel.setVisible(false);

    modButton.setClickingTogglesState(true);
    modButton.onClick = [this]
    {
        const bool on = modButton.getToggleState();
        modPanel.setVisible(on);
        if (on)
        {
            songPanel.setVisible(false);
            midiPanel.setVisible(false);
            visPanel.setVisible(false);
            songButton.setToggleState(false, juce::dontSendNotification);
            midiButton.setToggleState(false, juce::dontSendNotification);
            visButton.setToggleState(false, juce::dontSendNotification);
            modPanel.toFront(true);
        }
    };
    addAndMakeVisible(modButton);
    addChildComponent(modPanel);
    modPanel.setVisible(false);

    midiButton.setClickingTogglesState(true);
    midiButton.onClick = [this]
    {
        const bool on = midiButton.getToggleState();
        midiPanel.setVisible(on);
        if (on)
        {
            songPanel.setVisible(false);
            modPanel.setVisible(false);
            visPanel.setVisible(false);
            songButton.setToggleState(false, juce::dontSendNotification);
            modButton.setToggleState(false, juce::dontSendNotification);
            visButton.setToggleState(false, juce::dontSendNotification);
            midiPanel.toFront(true);
        }
    };
    addAndMakeVisible(midiButton);
    addChildComponent(midiPanel);
    midiPanel.setVisible(false);

    visButton.setClickingTogglesState(true);
    visButton.onClick = [this]
    {
        const bool on = visButton.getToggleState();
        visPanel.setVisible(on);
        if (on)
        {
            songPanel.setVisible(false);
            modPanel.setVisible(false);
            midiPanel.setVisible(false);
            songButton.setToggleState(false, juce::dontSendNotification);
            modButton.setToggleState(false, juce::dontSendNotification);
            midiButton.setToggleState(false, juce::dontSendNotification);
            visPanel.toFront(true);
        }
    };
    addAndMakeVisible(visButton);
    addChildComponent(visPanel);
    visPanel.setVisible(false);

    inputButton.setClickingTogglesState(true);
    inputButton.setToggleState(processor.liveInput(), juce::dontSendNotification);
    inputButton.onClick = [this]
    {
        processor.setLiveInput(inputButton.getToggleState());
        inputButton.setButtonText(inputButton.getToggleState() ? "INPUT ON" : "INPUT");
    };
    addAndMakeVisible(inputButton);

    static const char* macroNames[] = { "FREEZE", "THROW", "SCATTER", "TIDE", "ERODE", "BLOOM" };
    for (int i = 0; i < 6; ++i)
    {
        auto label = std::make_unique<juce::Label>(macroNames[i], macroNames[i]);
        label->setFont(smallFont(8.0f));
        label->setColour(juce::Label::textColourId, kDim);
        addAndMakeVisible(*label);
        macroLabels[static_cast<size_t>(i)] = std::move(label);

        auto slider = std::make_unique<juce::Slider>();
        slider->setSliderStyle(juce::Slider::LinearHorizontal);
        slider->setTextBoxStyle(juce::Slider::TextBoxRight, false, 36, 16);
        slider->setRange(0.0, 100.0, 1.0);
        slider->setValue(processor.macroValue(i) * 100.0, juce::dontSendNotification);
        slider->onValueChange = [this, i, ptr = slider.get()]
        {
            processor.setMacro(i, static_cast<float>(ptr->getValue() / 100.0));
        };
        addAndMakeVisible(*slider);
        macroSliders[static_cast<size_t>(i)] = std::move(slider);
    }

    loadButton.onClick = [this] { openSampleChooser(); };
    sampleLabel.setFont(smallFont(9.0f));
    sampleLabel.setColour(juce::Label::textColourId, kDim);
    sampleLabel.setText("SAMPLE: NONE", juce::dontSendNotification);

    addAndMakeVisible(trackPanel);
    addAndMakeVisible(fxPanel);

    setSize(1180, 820);
    setResizable(false, false);
    buildTrackPanel();
    buildFxPanel();
    syncSceneButtons();

    // Brand mode may already have been chosen by ACNA_THEME before this
    // editor was created, so re-apply the palette once the UI exists.
    refreshBrandPalette();
    laf.refreshColours();
    sendLookAndFeelChange();

    startTimerHz(30);
}

AcnaMicrojamEditor::~AcnaMicrojamEditor()
{
    stopTimer();
    setLookAndFeel(nullptr);
}

bool AcnaMicrojamEditor::keyPressed(const juce::KeyPress& key)
{
    if (acna::brandtheme::handleThemeKey (key))
    {
        refreshBrandPalette();
        laf.refreshColours();
        sendLookAndFeelChange();
        repaint();
        return true;
    }
    return false;
}

void AcnaMicrojamEditor::paint(juce::Graphics& g)
{
    g.fillAll(kBg);

    if (acna::brandtheme::palette().technical)
    {
        auto tech = getLocalBounds().toFloat();
        acna::brandtheme::drawTechnicalGrid (g, tech, kLine, 24.0f, 0.25f);
        acna::brandtheme::drawCalibrationMarks (g, tech.removeFromBottom (16.0f),
                                                kDim, 32, 0.5f);
    }

    g.setColour(kLine);
    g.drawHorizontalLine(56, 0.0f, static_cast<float>(getWidth()));

    acna::brand::drawMark (g, juce::Rectangle<float> (14.0f, 10.0f, 28.0f, 28.0f),
                           kText, kMint);

    g.setColour(kMint.withAlpha(0.35f));
    g.fillRect(16, 56, 42, 1);

    g.setColour(kDim);
    g.setFont(smallFont(8.0f));
    g.drawText("SHIFT=STORE · CTRL=CHAIN", 990, 60, 180, 24, juce::Justification::centredLeft);
    g.drawText("SEQUENCER", 16, 128, 120, 12, juce::Justification::centredLeft);

    g.setColour(kLine);
    g.fillRect(916.0f, 68.0f, 62.0f, 8.0f);
    g.setColour(kMint);
    g.fillRect(916.0f, 68.0f, 62.0f * juce::jlimit(0.0f, 1.0f, processor.inputLevel()), 8.0f);

    g.setColour(kPanel);
    g.fillRoundedRectangle(trackPanel.getBounds().toFloat(), 4.0f);
    g.fillRoundedRectangle(fxPanel.getBounds().toFloat(), 4.0f);
    g.setColour(kLine);
    g.drawRoundedRectangle(trackPanel.getBounds().toFloat(), 4.0f, 1.0f);
    g.drawRoundedRectangle(fxPanel.getBounds().toFloat(), 4.0f, 1.0f);

    g.setColour(kDim);
    g.setFont(smallFont(8.0f));
    g.drawText("VOICE / SAMPLE / PATTERN", trackPanel.getX() + 12, trackPanel.getY() + 40, 260, 10,
               juce::Justification::centredLeft);
    g.drawText("MASTER FX", fxPanel.getX() + 12, fxPanel.getY() + 40, 200, 10,
               juce::Justification::centredLeft);
}

void AcnaMicrojamEditor::resized()
{
    titleLabel.setBounds(52, 10, 270, 26);
    playButton.setBounds(330, 11, 76, 32);

    bpmLabel.setBounds(424, 4, 80, 12);
    bpmSlider.setBounds(424, 18, 96, 24);
    masterLabel.setBounds(536, 4, 80, 12);
    masterSlider.setBounds(536, 18, 110, 24);

    for (int i = 0; i < AcnaMicrojamProcessor::kScenes; ++i)
        sceneButtons[static_cast<size_t>(i)]->setBounds(16 + i * 50, 60, 44, 24);
    chainButton.setBounds(426, 60, 70, 24);
    sceneBarsBox.setBounds(504, 60, 76, 24);
    songButton.setBounds(588, 60, 62, 24);
    modButton.setBounds(656, 60, 58, 24);
    midiButton.setBounds(720, 60, 58, 24);
    visButton.setBounds(784, 60, 48, 24);
    inputButton.setBounds(838, 60, 72, 24);
    songPanel.setBounds(370, 126, 420, 330);
    modPanel.setBounds(310, 120, 560, 300);
    midiPanel.setBounds(330, 130, 520, 330);
    visPanel.setBounds(210, 100, 760, 440);

    for (int i = 0; i < 6; ++i)
    {
        macroLabels[static_cast<size_t>(i)]->setBounds(16 + i * 190, 94, 170, 10);
        macroSliders[static_cast<size_t>(i)]->setBounds(16 + i * 190, 106, 170, 20);
    }

    for (int i = 0; i < static_cast<int>(rows.size()); ++i)
        rows[static_cast<size_t>(i)]->setBounds(16, 140 + i * 26, getWidth() - 32, 24);

    const int panelY = 408;
    const int panelH = getHeight() - panelY - 16;
    trackPanel.setBounds(16, panelY, 570, panelH);
    fxPanel.setBounds(600, panelY, 564, panelH);
}

void AcnaMicrojamEditor::addFxControl(const juce::String& paramId, const juce::String& name,
                                      int x, int y, int w, int h)
{
    auto label = std::make_unique<juce::Label>(name, name);
    label->setFont(smallFont(9.0f));
    label->setColour(juce::Label::textColourId, kDim);
    fxPanel.addAndMakeVisible(*label);
    label->setBounds(x, y, w, 12);

    auto slider = std::make_unique<juce::Slider>();
    slider->setSliderStyle(juce::Slider::LinearHorizontal);
    slider->setTextBoxStyle(juce::Slider::TextBoxRight, false, 46, 18);
    fxPanel.addAndMakeVisible(*slider);
    slider->setBounds(x, y + 14, w, h - 14);

    fxAttachments.push_back(std::make_unique<juce::AudioProcessorValueTreeState::SliderAttachment>(
        processor.apvts, paramId, *slider));
    fxSliders.push_back(std::move(slider));
    fxLabels.push_back(std::move(label));
}

void AcnaMicrojamEditor::buildFxPanel()
{
    fxPanel.removeAllChildren();
    fxSliders.clear();
    fxLabels.clear();
    fxAttachments.clear();

    const int w = (fxPanel.getWidth() - 36) / 2;
    const int h = 62;
    const int x0 = 12, y0 = 52;
    const int x1 = 24 + w;

    addFxControl("delayMix", "DELAY MIX", x0, y0 + 0 * 70, w, h);
    addFxControl("delayFeedback", "DELAY FEEDBACK", x1, y0 + 0 * 70, w, h);
    addFxControl("delayTime", "DELAY TIME", x0, y0 + 1 * 70, w, h);
    addFxControl("reverbMix", "REVERB MIX", x1, y0 + 1 * 70, w, h);
    addFxControl("reverbSize", "REVERB SIZE", x0, y0 + 2 * 70, w, h);
    addFxControl("filter", "FILTER", x1, y0 + 2 * 70, w, h);
    addFxControl("drive", "DRIVE", x0, y0 + 3 * 70, w, h);
    addFxControl("master", "OUTPUT", x1, y0 + 3 * 70, w, h);
    addFxControl("tape", "TAPE", x0, y0 + 4 * 70, w, h);
    addFxControl("spring", "SPRING", x1, y0 + 4 * 70, w, h);
}

void AcnaMicrojamEditor::addTrackMix(const juce::String& paramId, const juce::String& name,
                                     int x, int y, int w, int h)
{
    auto label = std::make_unique<juce::Label>(name, name);
    label->setFont(smallFont(8.5f));
    label->setColour(juce::Label::textColourId, kDim);
    trackPanel.addAndMakeVisible(*label);
    label->setBounds(x, y, w, 12);

    auto slider = std::make_unique<juce::Slider>();
    slider->setSliderStyle(juce::Slider::LinearHorizontal);
    slider->setTextBoxStyle(juce::Slider::TextBoxRight, false, 42, 17);
    trackPanel.addAndMakeVisible(*slider);
    slider->setBounds(x, y + 13, w, h - 13);

    trackAttachments.push_back(std::make_unique<juce::AudioProcessorValueTreeState::SliderAttachment>(
        processor.apvts, paramId, *slider));
    trackSliders.push_back(std::move(slider));
    trackLabels.push_back(std::move(label));
}

void AcnaMicrojamEditor::addDirect(const juce::String& name, double min, double max, double step,
                                   float initial, std::atomic<float>* target,
                                   int x, int y, int w, int h, bool regenerate)
{
    auto label = std::make_unique<juce::Label>(name, name);
    label->setFont(smallFont(8.5f));
    label->setColour(juce::Label::textColourId, kDim);
    trackPanel.addAndMakeVisible(*label);
    label->setBounds(x, y, w, 12);

    auto slider = std::make_unique<juce::Slider>();
    slider->setSliderStyle(juce::Slider::LinearHorizontal);
    slider->setTextBoxStyle(juce::Slider::TextBoxRight, false, 44, 17);
    slider->setRange(min, max, step);
    slider->setValue(initial, juce::dontSendNotification);
    slider->onValueChange = [this, sliderPtr = slider.get(), target, regenerate]
    {
        target->store(static_cast<float>(sliderPtr->getValue()));
        if (regenerate && selectedTrack >= 0)
            processor.regenerateTrack(selectedTrack);
    };
    trackPanel.addAndMakeVisible(*slider);
    slider->setBounds(x, y + 13, w, h - 13);

    trackSliders.push_back(std::move(slider));
    trackLabels.push_back(std::move(label));
}

void AcnaMicrojamEditor::addDirectInt(const juce::String& name, int min, int max,
                                      int initial, std::atomic<int>* target, bool regenerate,
                                      int x, int y, int w, int h)
{
    auto label = std::make_unique<juce::Label>(name, name);
    label->setFont(smallFont(8.5f));
    label->setColour(juce::Label::textColourId, kDim);
    trackPanel.addAndMakeVisible(*label);
    label->setBounds(x, y, w, 12);

    auto slider = std::make_unique<juce::Slider>();
    slider->setSliderStyle(juce::Slider::LinearHorizontal);
    slider->setTextBoxStyle(juce::Slider::TextBoxRight, false, 36, 17);
    slider->setRange(static_cast<double>(min), static_cast<double>(max), 1.0);
    slider->setValue(static_cast<double>(initial), juce::dontSendNotification);
    slider->onValueChange = [this, sliderPtr = slider.get(), target, regenerate]
    {
        target->store(static_cast<int>(std::round(sliderPtr->getValue())));
        if (regenerate && selectedTrack >= 0)
            processor.regenerateTrack(selectedTrack);
    };
    trackPanel.addAndMakeVisible(*slider);
    slider->setBounds(x, y + 13, w, h - 13);

    trackSliders.push_back(std::move(slider));
    trackLabels.push_back(std::move(label));
}

void AcnaMicrojamEditor::buildTrackPanel()
{
    trackPanel.removeAllChildren();
    trackSliders.clear();
    trackLabels.clear();
    trackAttachments.clear();

    trackPanel.addAndMakeVisible(trackSelect);
    trackPanel.addAndMakeVisible(waveBox);
    trackPanel.addAndMakeVisible(algorithmBox);
    trackPanel.addAndMakeVisible(grainSourceBox);
    trackPanel.addAndMakeVisible(sampleSourceBox);
    trackPanel.addAndMakeVisible(resampleButton);
    trackPanel.addAndMakeVisible(regenButton);
    trackPanel.addAndMakeVisible(mutateButton);
    trackPanel.addAndMakeVisible(loadButton);
    trackPanel.addAndMakeVisible(sampleLabel);

    trackSelect.setBounds(12, 10, 110, 24);
    waveBox.setBounds(128, 10, 74, 24);
    algorithmBox.setBounds(208, 10, 108, 24);
    regenButton.setBounds(322, 10, 56, 24);
    mutateButton.setBounds(384, 10, 62, 24);
    loadButton.setBounds(452, 10, 106, 24);
    grainSourceBox.setBounds(310, 38, 84, 20);
    sampleSourceBox.setBounds(232, 38, 72, 20);
    resampleButton.setBounds(400, 38, 158, 20);
    sampleLabel.setBounds(12, 38, 214, 16);

    const int cols = 4;
    const int cellW = (trackPanel.getWidth() - 24) / cols;
    const int cellH = 46;
    const int x0 = 12;
    const int y0 = 64;

    auto pos = [&](int i, int& x, int& y)
    {
        x = x0 + (i % cols) * cellW;
        y = y0 + (i / cols) * cellH;
    };

    auto& tr = processor.track(selectedTrack);
    const juce::String p = "t" + juce::String(selectedTrack);

    int x, y;
    pos(0, x, y); addTrackMix(p + "_gain", "GAIN", x, y, cellW - 8, cellH - 4);
    pos(1, x, y); addTrackMix(p + "_pan", "PAN", x, y, cellW - 8, cellH - 4);
    pos(2, x, y); addTrackMix(p + "_sendA", "DELAY SEND", x, y, cellW - 8, cellH - 4);
    pos(3, x, y); addTrackMix(p + "_sendB", "REVERB SEND", x, y, cellW - 8, cellH - 4);

    pos(4, x, y); addDirectInt("LENGTH", 1, 64, tr.length.load(), &tr.length, true, x, y, cellW - 8, cellH - 4);
    pos(5, x, y); addDirect("DENSITY", 0.0, 1.0, 0.01, tr.density.load(), &tr.density, x, y, cellW - 8, cellH - 4, true);
    pos(6, x, y); addDirect("MUTATION", 0.0, 1.0, 0.01, tr.mutation.load(), &tr.mutation, x, y, cellW - 8, cellH - 4, true);
    pos(7, x, y); addDirect("PROBABILITY", 0.0, 1.0, 0.01, tr.probability.load(), &tr.probability, x, y, cellW - 8, cellH - 4);

    pos(8, x, y); addDirectInt("CLOCK", 1, 8, tr.clock.load(), &tr.clock, false, x, y, cellW - 8, cellH - 4);
    pos(9, x, y); addDirectInt("PHASE", 0, 63, tr.phase.load(), &tr.phase, false, x, y, cellW - 8, cellH - 4);
    pos(10, x, y); addDirectInt("RATCHET", 1, 4, tr.ratchet.load(), &tr.ratchet, false, x, y, cellW - 8, cellH - 4);
    pos(11, x, y); addDirect("ATTACK", 0.001, 2.0, 0.001, tr.attack.load(), &tr.attack, x, y, cellW - 8, cellH - 4);

    pos(12, x, y); addDirect("DECAY", 0.01, 2.0, 0.01, tr.decay.load(), &tr.decay, x, y, cellW - 8, cellH - 4);
    pos(13, x, y); addDirect("SUSTAIN", 0.0, 1.0, 0.01, tr.sustain.load(), &tr.sustain, x, y, cellW - 8, cellH - 4);
    pos(14, x, y); addDirect("RELEASE", 0.01, 3.0, 0.01, tr.release.load(), &tr.release, x, y, cellW - 8, cellH - 4);
    pos(15, x, y); addDirect("CUTOFF", 80.0, 16000.0, 10.0, tr.cutoff.load(), &tr.cutoff, x, y, cellW - 8, cellH - 4);

    pos(16, x, y); addDirect("DETUNE", 0.0, 50.0, 1.0, tr.detune.load(), &tr.detune, x, y, cellW - 8, cellH - 4);
    pos(17, x, y); addDirect("GRAIN POS", 0.0, 1.0, 0.01, tr.grainPos.load(), &tr.grainPos, x, y, cellW - 8, cellH - 4);
    pos(18, x, y); addDirect("GRAIN SIZE", 0.01, 0.40, 0.01, tr.grainSize.load(), &tr.grainSize, x, y, cellW - 8, cellH - 4);
    pos(19, x, y); addDirect("GRAIN PITCH", -24.0, 24.0, 1.0, tr.grainPitch.load(), &tr.grainPitch, x, y, cellW - 8, cellH - 4);
    pos(20, x, y); addDirect("GRAIN REV", 0.0, 1.0, 0.01, tr.grainReverse.load(), &tr.grainReverse, x, y, cellW - 8, cellH - 4);
    pos(21, x, y); addDirect("DRUM PITCH", -24.0, 24.0, 1.0, tr.drumPitch.load(), &tr.drumPitch, x, y, cellW - 8, cellH - 4);
    pos(22, x, y); addDirect("DRUM DECAY", 0.15, 4.0, 0.01, tr.drumDecay.load(), &tr.drumDecay, x, y, cellW - 8, cellH - 4);
    pos(23, x, y); addDirect("DRUM TONE", 0.2, 3.0, 0.01, tr.drumTone.load(), &tr.drumTone, x, y, cellW - 8, cellH - 4);
    pos(24, x, y); addDirect("DRUM NOISE", 0.0, 1.0, 0.01, tr.drumNoise.load(), &tr.drumNoise, x, y, cellW - 8, cellH - 4);
    pos(25, x, y); addDirect("GRAIN SEND", 0.0, 1.0, 0.01, tr.grainSend.load(), &tr.grainSend, x, y, cellW - 8, cellH - 4);
    pos(26, x, y); addDirect("GRAIN DENS", 0.05, 1.0, 0.01, tr.grainDensity.load(), &tr.grainDensity, x, y, cellW - 8, cellH - 4);
    pos(27, x, y); addDirect("TIMING", 0.0, 0.95, 0.01, tr.timing.load(), &tr.timing, x, y, cellW - 8, cellH - 4);

    algorithmBox.setSelectedId(tr.algorithm.load() + 1, juce::dontSendNotification);
    waveBox.setSelectedId(tr.wave.load() + 1, juce::dontSendNotification);
    grainSourceBox.setSelectedId(tr.grainLive.load() ? 2 : 1, juce::dontSendNotification);
    sampleSourceBox.setSelectedId(tr.sampleSource.load() + 1, juce::dontSendNotification);
    sampleLabel.setText("SAMPLE: " + (processor.sampleName().isEmpty() ? juce::String("NONE") : processor.sampleName()),
                        juce::dontSendNotification);
}

void AcnaMicrojamEditor::openSampleChooser()
{
    chooser = std::make_unique<juce::FileChooser>("Load a sample",
        juce::File::getSpecialLocation(juce::File::userMusicDirectory),
        "*.wav;*.aif;*.aiff;*.flac;*.mp3");
    chooser->launchAsync(juce::FileBrowserComponent::openMode | juce::FileBrowserComponent::canSelectFiles,
        [this](const juce::FileChooser& fc)
        {
            const auto file = fc.getResult();
            if (file.existsAsFile())
            {
                const int bank = juce::jlimit(0, AcnaMicrojamProcessor::kBanks - 1,
                                              sampleSourceBox.getSelectedId() - 1);
                processor.loadSampleToBank(file, bank);
                if (selectedTrack >= 0)
                    processor.track(selectedTrack).sampleSource.store(bank);
                sampleSourceBox.setSelectedId(bank + 1, juce::dontSendNotification);
            }
        });
}

void AcnaMicrojamEditor::syncSceneButtons()
{
    for (int i = 0; i < AcnaMicrojamProcessor::kScenes; ++i)
    {
        auto& b = *sceneButtons[static_cast<size_t>(i)];
        const bool filled = processor.sceneFilled(i);
        const bool active = processor.sceneIndex() == i;
        b.setButtonText(juce::String::charToString(static_cast<juce::juce_wchar>('A' + i)));
        b.setColour(juce::TextButton::buttonColourId,
                    active ? kMint.withAlpha(0.35f) : (filled ? kPanel2 : kPanel));
        const bool inChain = processor.getChainOn(i);
        b.setColour(juce::TextButton::textColourOffId, filled ? (inChain ? kText : kDim) : kDim);
    }
    chainButton.setToggleState(processor.chainEnabled(), juce::dontSendNotification);
    if (sceneBarsBox.getSelectedId() != processor.sceneBars())
        sceneBarsBox.setSelectedId(processor.sceneBars(), juce::dontSendNotification);

    for (int i = 0; i < 6; ++i)
    {
        auto& s = *macroSliders[static_cast<size_t>(i)];
        const auto v = processor.macroValue(i) * 100.0;
        if (std::abs(s.getValue() - v) > 0.01)
            s.setValue(v, juce::dontSendNotification);
    }
}

void AcnaMicrojamEditor::timerCallback()
{
    playButton.setButtonText(processor.isPlaying() ? "STOP" : "PLAY");
    for (auto& row : rows)
        if (row) row->refresh();

    syncSceneButtons();

    const int bank = selectedTrack >= 0
                   ? juce::jlimit(0, AcnaMicrojamProcessor::kBanks - 1, processor.track(selectedTrack).sampleSource.load())
                   : 0;
    const juce::String name = processor.bankName(bank);
    const juce::String text = (processor.isResampling() ? "CAPTURING  " : "")
                            + juce::String("BANK ") + juce::String::charToString(static_cast<juce::juce_wchar>('A' + bank))
                            + ": " + (name.isEmpty() ? "EMPTY" : name);
    if (sampleLabel.getText() != text)
        sampleLabel.setText(text, juce::dontSendNotification);

    if (selectedTrack >= 0)
    {
        const int sourceId = juce::jlimit(0, AcnaMicrojamProcessor::kBanks - 1,
            processor.track(selectedTrack).sampleSource.load()) + 1;
        if (!sampleSourceBox.isMouseButtonDown() && sampleSourceBox.getSelectedId() != sourceId)
            sampleSourceBox.setSelectedId(sourceId, juce::dontSendNotification);

        const int grainId = processor.track(selectedTrack).grainLive.load() ? 2 : 1;
        if (!grainSourceBox.isMouseButtonDown() && grainSourceBox.getSelectedId() != grainId)
            grainSourceBox.setSelectedId(grainId, juce::dontSendNotification);
    }

    if (inputButton.getToggleState() != processor.liveInput())
        inputButton.setToggleState(processor.liveInput(), juce::dontSendNotification);

    const juce::String inputText = processor.liveInput() ? "INPUT ON" : "INPUT";
    if (inputButton.getButtonText() != inputText)
        inputButton.setButtonText(inputText);

    repaint();
}
