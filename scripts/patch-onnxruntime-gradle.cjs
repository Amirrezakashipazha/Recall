#!/usr/bin/env node
/* global __dirname */
/**
 * Patches `onnxruntime-react-native`'s Android Gradle script for Gradle 9.
 *
 * `onnxruntime-react-native@1.24.3` still calls `VersionNumber.parse(...)` in
 * `android/build.gradle`. That class lived in `org.gradle.util` and was removed
 * in Gradle 9, which is what the React Native 0.86 / Expo SDK 57 template uses,
 * so the project fails to configure with:
 *
 *   Could not get unknown property 'VersionNumber'
 *
 * The guarded branch only did anything for React Native < 0.71, where fbjni had
 * to be extracted explicitly; react-android provides it now. Upstream fix:
 * https://github.com/microsoft/onnxruntime/pull/27385
 *
 * Runs from `postinstall` so every install — local or EAS — is patched before
 * Gradle ever sees the file. Idempotent, and loud if a future release changes
 * the block instead of fixing it.
 */

const fs = require('node:fs');
const path = require('node:path');

const GRADLE_FILE = path.join(
  __dirname,
  '..',
  'node_modules',
  'onnxruntime-react-native',
  'android',
  'build.gradle'
);

// The `if` line, its two `extractLibs` lines, and the closing brace.
const VERSION_BLOCK =
  /[ \t]*if \(VersionNumber\.parse\(REACT_NATIVE_VERSION\)[^\r\n]*\r?\n(?:[^\r\n]*\r?\n){2}[ \t]*\}[ \t]*\r?\n/;

const MARKER = 'Patched for Gradle 9 by scripts/patch-onnxruntime-gradle.cjs';

function main() {
  if (!fs.existsSync(GRADLE_FILE)) {
    console.log('[patch-onnxruntime] onnxruntime-react-native is not installed, skipping');
    return;
  }

  const source = fs.readFileSync(GRADLE_FILE, 'utf8');

  if (source.includes(MARKER)) {
    console.log('[patch-onnxruntime] already patched for Gradle 9');
    return;
  }

  if (!source.includes('VersionNumber.parse')) {
    console.log('[patch-onnxruntime] no VersionNumber usage found, nothing to patch');
    return;
  }

  if (!VERSION_BLOCK.test(source)) {
    throw new Error(
      '[patch-onnxruntime] found VersionNumber but not the expected block; ' +
        'review onnxruntime-react-native/android/build.gradle before upgrading'
    );
  }

  const eol = source.includes('\r\n') ? '\r\n' : '\n';
  const replacement = [
    `  // ${MARKER}.`,
    '  // VersionNumber was removed in Gradle 9; this branch only applied to',
    '  // React Native < 0.71. Upstream fix: microsoft/onnxruntime#27385.',
    '',
  ].join(eol);

  fs.writeFileSync(GRADLE_FILE, source.replace(VERSION_BLOCK, replacement), 'utf8');
  console.log('[patch-onnxruntime] build.gradle patched for Gradle 9');
}

main();
