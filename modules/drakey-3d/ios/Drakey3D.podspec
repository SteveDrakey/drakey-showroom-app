Pod::Spec.new do |s|
  s.name           = 'Drakey3D'
  s.version        = '1.0.0'
  s.summary        = 'Shows the showroom models in 3D and in the room, with RealityKit'
  s.author         = 'Drakey3DPrints'
  s.homepage       = 'https://print-showcase.drakey.co.uk'
  s.license        = 'UNLICENSED'
  s.platforms      = { :ios => '18.0' }
  s.swift_version  = '5.9'
  s.source         = { git: '' }
  s.static_framework = true
  s.dependency 'ExpoModulesCore'
  s.frameworks     = 'ARKit', 'RealityKit', 'AVFoundation', 'MapKit', 'MetricKit'
  s.libraries      = 'c++'
  s.source_files   = '**/*.{h,cpp,swift}'
  s.resource_bundles = { 'Drakey3DPlaces' => ['Places/*.room'] }
  s.public_header_files = 'DrakeyMesh.h'
  s.pod_target_xcconfig = { 'DEFINES_MODULE' => 'YES', 'CLANG_CXX_LANGUAGE_STANDARD' => 'c++17' }
end
