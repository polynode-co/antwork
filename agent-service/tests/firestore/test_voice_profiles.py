"""Unit tests for voice-profile reshaping helpers (pure, no Firestore)."""

from __future__ import annotations

from app.firestore import voice_profiles


class TestFlattenBilingual:
    def test_bilingual_dict_returns_english(self):
        assert voice_profiles._flatten_bilingual({"en": "Hello", "es": "Hola"}) == "Hello"

    def test_falls_back_to_spanish_when_english_missing_or_empty(self):
        assert voice_profiles._flatten_bilingual({"en": "", "es": "Hola"}) == "Hola"
        assert voice_profiles._flatten_bilingual({"es": "Hola"}) == "Hola"

    def test_empty_bilingual_returns_empty_string(self):
        assert voice_profiles._flatten_bilingual({"en": "", "es": ""}) == ""

    def test_recurses_into_lists(self):
        value = [{"en": "a", "es": "x"}, {"en": "b", "es": "y"}]
        assert voice_profiles._flatten_bilingual(value) == ["a", "b"]

    def test_passes_through_scalars_and_plain_dicts(self):
        assert voice_profiles._flatten_bilingual("plain") == "plain"
        assert voice_profiles._flatten_bilingual(42) == 42
        assert voice_profiles._flatten_bilingual({"tone": "warm"}) == {"tone": "warm"}


class TestSlimVoiceAnalysis:
    def test_none_or_empty_returns_none(self):
        assert voice_profiles.slim_voice_analysis(None) is None
        assert voice_profiles.slim_voice_analysis({}) is None

    def test_keeps_only_whitelisted_fields(self):
        full = {
            "toneDescriptors": ["warm"],
            "writingStyle": "punchy",
            "emojiUsage": "sparse",
            "heavyUnusedField": "x" * 1000,
        }
        slim = voice_profiles.slim_voice_analysis(full)
        assert set(slim.keys()) <= set(voice_profiles._VOICE_KEEP_FIELDS)
        assert "heavyUnusedField" not in slim
        assert slim["toneDescriptors"] == ["warm"]

    def test_caps_example_phrases_at_three(self):
        slim = voice_profiles.slim_voice_analysis({"examplePhrases": ["a", "b", "c", "d", "e"]})
        assert slim["examplePhrases"] == ["a", "b", "c"]

    def test_flattens_bilingual_field_values(self):
        slim = voice_profiles.slim_voice_analysis({"writingStyle": {"en": "EN", "es": "ES"}})
        assert slim["writingStyle"] == "EN"
