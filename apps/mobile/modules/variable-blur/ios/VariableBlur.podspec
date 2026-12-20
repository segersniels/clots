Pod::Spec.new do |s|
  s.name           = 'VariableBlur'
  s.version        = '1.0.0'
  s.summary        = 'A progressive blur that grows towards one edge.'
  s.description    = 'Blurs the views behind it with a radius that grows from the bottom to the top, with no tint.'
  s.author         = 'clots'
  s.homepage       = 'https://clots.app'
  s.platforms      = {
    :ios => '16.4',
  }
  s.source         = { :path => '.' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'
  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
  }

  s.source_files = "**/*.{h,m,mm,swift,hpp,cpp}"
end
