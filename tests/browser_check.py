"""Compatibility entry point for the continuous-rig acceptance suite.

Historical shape-only results remain in docs/evidence/. New checks and evidence
are managed in a temporary run directory by motion_contract.py.
"""
import runpy
import sys
from pathlib import Path

if __name__ == '__main__':
    sys.dont_write_bytecode = True
    runpy.run_path(str(Path(__file__).with_name('motion_contract.py')), run_name='__main__')
