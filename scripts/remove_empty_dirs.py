#!/usr/bin/env python3
import os
import sys

def find_and_remove_empty_dirs(root_dir):
    empty_dirs = []
    
    # Walk through directory tree bottom-up
    for root, dirs, files in os.walk(root_dir, topdown=False):
        # Check if directory is empty
        try:
            if not os.listdir(root):
                empty_dirs.append(root)
        except (OSError, PermissionError):
            pass
    
    if not empty_dirs:
        print("No empty directories found.")
        return
    
    print("Found empty directories:")
    for dir_path in sorted(empty_dirs):
        print(f"  {dir_path}")
    
    print("\nRemoving empty directories...")
    for dir_path in sorted(empty_dirs, reverse=True):
        try:
            os.rmdir(dir_path)
            print(f"  Removed: {dir_path}")
        except OSError as e:
            print(f"  Error removing {dir_path}: {e}")

if __name__ == "__main__":
    root = sys.argv[1] if len(sys.argv) > 1 else "."
    find_and_remove_empty_dirs(root)








