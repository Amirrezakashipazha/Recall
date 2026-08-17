Pod::Spec.new do |s|
  s.name           = 'ScreenshotMonitor'
  s.version        = '0.1.0'
  s.summary        = 'Automatic screenshot discovery for Recall.'
  s.description    = 'Detects newly created screenshots through PhotoKit and forwards them to JavaScript.'
  s.author         = 'Recall'
  s.homepage       = 'https://example.com/recall'
  s.platforms      = {
    :ios => '16.4'
  }
  s.swift_version  = '5.9'
  s.source         = { git: '' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'

  s.source_files = "**/*.{h,m,mm,swift,hpp,cpp}"
  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
    'SWIFT_COMPILATION_MODE' => 'wholemodule'
  }
end
