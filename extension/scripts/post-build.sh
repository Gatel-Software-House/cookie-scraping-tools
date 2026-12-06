#!/bin/bash
# Post-build script to ensure all assets are in place

echo "Post-build: Verifying dist structure..."

# Ensure icons directory exists in dist
mkdir -p dist/icons

# Copy icons if not already there
if [ -d "public/icons" ]; then
  cp -r public/icons/* dist/icons/ 2>/dev/null || true
fi

# Copy manifest
if [ -f "public/manifest.json" ]; then
  cp public/manifest.json dist/manifest.json
fi

echo "Post-build: Complete"
