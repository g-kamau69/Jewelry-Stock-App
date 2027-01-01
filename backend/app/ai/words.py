"""The words the photo model may say about a piece.

The model was trained on photos together with their captions, so a photo and a
sentence that fits it get arrows that point the same way. We write down what a
piece can be, in a few sentences each, and the sentence that fits best wins.

The sentences were turned into numbers once, by make_words.py, and those are
kept in words-siglip2-base.npz. So the worker needs no second model. After a
change here, run make_words.py again. A test fails until that is done.

Only what an eye can see belongs here. A photo can not show if gold is solid
or plated, its karat, its weight, or if a stone is real. So the metal is
"Gold-coloured", never "Gold", and there is no word at all for the rest.
"""
import hashlib
import json

# What each sentence is put in. The average of the three is steadier than one.
FORMS = ["a photo of {}.", "{}", "a product photo of {} on a plain background."]

# What it is, by the letters of the category the shop starts with.
CATEGORY = {
    "NK": ["a necklace", "a pendant on a chain"],
    "ER": ["a pair of earrings", "earrings"],
    "BR": ["a bracelet", "a bangle"],
    "RG": ["a ring", "a finger ring"],
    # A bracelet lying flat looks the same, so only a foot makes it an anklet.
    "AN": ["an anklet worn on an ankle", "an ankle bracelet on a foot"],
    "WT": ["a wrist watch", "a watch"],
    "ST": ["a jewelry set with a necklace and earrings", "a matching jewelry set"],
    "OT": ["a brooch", "a hair clip", "a keychain", "a jewelry box"],
}

METAL = {
    "Gold-coloured": ["yellow gold jewelry", "gold-coloured jewelry"],
    "Silver-coloured": ["silver jewelry", "silver-coloured jewelry"],
    "Rose gold-coloured": ["rose gold jewelry", "pink gold jewelry"],
    "": ["a string of coloured beads", "a leather strap", "a cord bracelet"],
}

# The same names as the colours on the phone, in frontend/src/lib/colours.js.
COLOUR = {
    "Gold": ["gold jewelry", "gold-coloured jewelry"],
    "Silver": ["silver jewelry", "silver-coloured jewelry"],
    "Rose gold": ["rose gold jewelry", "pink gold jewelry"],
    "Black": ["black jewelry", "jewelry with black stones"],
    "White": ["white jewelry", "jewelry with white pearls"],
    "Blue": ["blue jewelry", "jewelry with blue stones"],
    "Green": ["green jewelry", "jewelry with green stones"],
    "Red": ["red jewelry", "jewelry with red stones"],
    "Pink": ["pink jewelry", "jewelry with pink stones"],
    "Brown": ["brown jewelry", "brown leather jewelry"],
    "Purple": ["purple jewelry", "jewelry with purple stones"],
}

# The style depends on what it is.
STYLE = {
    "NK": {
        "Pendant": ["a pendant necklace"],
        "Chain": ["a plain chain necklace", "a chain necklace with no pendant"],
        "Beaded": ["a bead necklace", "a string of beads"],
    },
    "ER": {
        "Stud": ["stud earrings"],
        "Hoop": ["hoop earrings"],
        "Drop": ["drop earrings", "dangle earrings"],
    },
    "BR": {
        "Bangle": ["a bangle bracelet"],
        "Tennis": ["a tennis bracelet"],
        "Chain": ["a chain bracelet", "a link bracelet"],
        "Beaded": ["a bead bracelet", "a bracelet made of beads"],
    },
    "RG": {
        "Solitaire": ["a solitaire ring"],
        "Band": ["a band ring", "a wedding band"],
    },
    "WT": {
        "Digital": ["a digital watch with a number display"],
        "Smart": ["a smartwatch with a touch screen"],
        "Leather": ["an analogue watch with a leather strap"],
        "Chain": ["an analogue watch with a metal bracelet"],
    },
}

DESIGN = {
    "Heart": ["heart shaped jewelry"],
    "Cross": ["cross shaped jewelry"],
    "Flower": ["flower shaped jewelry"],
    "Star": ["star shaped jewelry"],
    "Infinity": ["infinity symbol jewelry"],
    "Butterfly": ["butterfly shaped jewelry"],
    "Leaf": ["leaf shaped jewelry"],
    "Moon": ["crescent moon jewelry"],
    "Snake": ["snake shaped jewelry"],
    "Pearl": ["pearl jewelry"],
    "": [  # most pieces have no such shape
        "jewelry", "plain jewelry", "simple jewelry with round stones",
        "a plain smooth band", "a plain chain", "round jewelry",
        "jewelry with a single stone",
    ],
}

GROUPS = {
    "category": CATEGORY,
    "metal": METAL,
    "colour": COLOUR,
    "design": DESIGN,
    **{f"style {prefix}": styles for prefix, styles in STYLE.items()},
}

# How sure the model must be before we show a word. Below it the field stays
# empty, because an empty field costs less than a wrong one that is missed.
SURE = {"category": 0.5, "metal": 0.6, "colour": 0.5, "design": 0.8, "style": 0.7}


def fingerprint() -> str:
    """Changes when the words do, so old numbers are noticed."""
    return hashlib.sha256(json.dumps([FORMS, GROUPS]).encode()).hexdigest()
