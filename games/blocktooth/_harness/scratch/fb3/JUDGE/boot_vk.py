# VK3C wrapper: run _harness/bootcheck.py with ANGLE Vulkan instead of d3d11 (the GPU is shared and d3d11 stalled);
# swaps the flag in common.FLAGS in place -- the harness itself is untouched.
import os, sys
H = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..', '..'))
sys.path.insert(0, H)
import common
common.FLAGS[:] = [("--use-angle=" + os.environ.get("ANGLE", "vulkan")) if f.startswith("--use-angle=") else f for f in common.FLAGS]
print("FLAGS:", common.FLAGS, flush=True)
sys.argv[0] = os.path.join(H, 'bootcheck.py')
import bootcheck as shots
raise SystemExit(shots.main())
