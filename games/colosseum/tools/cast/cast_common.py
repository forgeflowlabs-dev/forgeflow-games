"""Shared paths and per-body settings for the tools/cast Blender scripts.

Imported by build_bodies.py and qc_bodies.py (both run inside Blender's bundled
Python, so this module must stay pure-Python + bpy/mathutils/numpy only).
"""
import os
from pathlib import Path

HERE = Path(__file__).resolve().parent                 # tools/cast
GAME = HERE.parent.parent                              # games/colosseum
TOOLS = GAME / "tools"
RIGGED = TOOLS / "mixamo_rigged"                       # <slug>/<slug>.fbx  (geometry + skeleton + weights)
TEXTURED = TOOLS / "mixamo_meshes"                     # <slug>.glb         (same mesh + material + 2k maps)
OUT = GAME / "assets" / "cast"                         # <slug>/body.glb
WORK = HERE / "_work"                                  # scratch (gitignored)
QC = HERE / "qc"                                       # renders (gitignored)

ANIM = Path(os.environ.get(
    "CAST_ANIM_DIR", r"F:\games\forgeflow-games-assets\_downloaded\mixamo\animations"))
XBOT_FBX = ANIM / "Sword_and_Shield_Pack" / "X Bot.fbx"

SLUGS = [
    "murmillo", "secutor", "thraex", "hoplomachus", "provocator", "retiarius",
    "dimachaerus", "crupellarius", "eques", "scissor", "minotaur",
]

# Stature in metres, measured as a BARE-HEAD crown height: the Head joint's
# height above the soles is mapped to the X Bot's Head-joint/crown ratio, so a
# helmet crest or a bull's horns ride ON TOP of this number instead of
# shrinking the man underneath them. Proportions (build) are never touched --
# one uniform scale per body. Varied on purpose so the cast is not eleven
# identical silhouettes; roughly heavy-armour = taller/bigger.
STATURE = {
    "murmillo": 1.80,      # heavy, big-shield line fighter
    "secutor": 1.80,       # the murmillo's pursuer, same weight class
    "thraex": 1.74,        # lighter, sica + parmula
    "hoplomachus": 1.76,
    "provocator": 1.78,
    "retiarius": 1.73,     # lightest, fastest, no helmet
    "dimachaerus": 1.77,
    "crupellarius": 1.85,  # encased in iron: the biggest man on the card
    "eques": 1.75,         # cavalryman, rider build
    "scissor": 1.82,
    "minotaur": 2.30,      # spectacle opponent, deliberately oversized
}

# Base-colour and normal-map edge length in the shipped GLB.
TEX_SIZE = 1024
# Ship the tangent-space normal map? Judged per body by an EEVEE sun render
# (see README); default on, a body can opt out here.
NORMAL_MAP = {s: True for s in SLUGS}
WEBP_QUALITY = 82
# Source-resolution texels of gutter padding filled before downscaling.
GUTTER_PX = 8

# Stress-pose clips (Mixamo X Bot skeleton) used by the QC pass.
QC_CLIPS = {
    "guard": (ANIM / "Sword_and_Shield_Pack" / "sword and shield block idle.fbx", "mid"),
    "slash": (ANIM / "Sword_and_Shield_Pack" / "sword and shield slash.fbx", "mid"),
    "death": (ANIM / "Sword_and_Shield_Pack" / "sword and shield death.fbx", "end"),
}

BLENDER = r"C:\Program Files\Blender Foundation\Blender 5.1\blender.exe"


def script_args(argv):
    """Arguments after Blender's `--` separator."""
    return argv[argv.index("--") + 1:] if "--" in argv else []
