from app.services.visemes import track_from_alignment


def evenly(text: str, step: float = 0.1) -> dict:
    """An ElevenLabs-style alignment with every character lasting `step` seconds."""
    return {
        "characters": list(text),
        "character_start_times_seconds": [i * step for i in range(len(text))],
        "character_end_times_seconds": [(i + 1) * step for i in range(len(text))],
    }


def shapes(text: str) -> list[str]:
    return track_from_alignment(evenly(text))["visemes"]


def test_inherent_a_and_silent_final_a():
    # न म स्ते: n+a, m+a, s (virama), t+e
    assert shapes("नमस्ते") == ["nn", "aa", "PP", "aa", "SS", "DD", "E"]
    # कि सा न: the final न has no "a" after it
    assert shapes("किसान") == ["kk", "I", "SS", "aa", "nn"]


def test_same_letters_in_gujarati_and_gurmukhi():
    assert shapes("કિસાન") == shapes("किसान") == shapes("ਕਿਸਾਨ")


def test_nukta_and_labials():
    assert shapes("फ़") == ["FF"]  # nukta turns ph into f
    assert shapes("बम")[0] == "PP"


def test_english_digraphs_and_pauses():
    track = track_from_alignment(evenly("the map"))
    assert track["visemes"][:2] == ["TH", "E"]
    assert "PP" in track["visemes"]
    assert track["source"] == "alignment"


def test_pause_closes_the_mouth():
    align = evenly("ma")
    align["characters"] += [" ", "m", "a"]
    align["character_start_times_seconds"] += [0.2, 0.6, 0.7]
    align["character_end_times_seconds"] += [0.6, 0.7, 0.8]
    track = track_from_alignment(align)
    gap_start = track["vtimes"][1] + track["vdurations"][1]
    assert track["vtimes"][2] - gap_start >= 120  # silence between the two words


def test_bad_input_gives_no_track():
    assert track_from_alignment({}) is None
    assert track_from_alignment({"characters": ["a"], "character_start_times_seconds": [], "character_end_times_seconds": []}) is None
