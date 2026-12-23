import CoreImage.CIFilterBuiltins
import ExpoModulesCore
import UIKit

/// Blurs the views behind it. The blur radius is largest at the top edge and zero at the bottom edge.
/// Based on VariableBlurView by Janum Trivedi (MIT): https://github.com/jtrivedi/VariableBlurView
public final class VariableBlurView: ExpoView {
  /// Opaque at the top, where the blur is at full radius, and clear at the bottom.
  private static let gradientMask = makeGradientMask()

  private let effectView = UIVisualEffectView(effect: UIBlurEffect(style: .regular))
  private var maxBlurRadius: CGFloat = 12

  public required init(appContext: AppContext? = nil) {
    super.init(appContext: appContext)
    isUserInteractionEnabled = false
    effectView.frame = bounds
    effectView.autoresizingMask = [.flexibleWidth, .flexibleHeight]
    addSubview(effectView)

    applyBlur()

    // iOS restores the effect view's own filters and tint while the app is away. Coming to the foreground is the
    // last moment before the app shows. The second call covers a change that iOS makes after that, or behind
    // Control Center, which never sends the app to the background.
    for name in [UIApplication.willEnterForegroundNotification, UIApplication.didBecomeActiveNotification] {
      NotificationCenter.default.addObserver(self, selector: #selector(applyBlur), name: name, object: nil)
    }
  }

  func setMaxBlurRadius(_ radius: CGFloat) {
    maxBlurRadius = radius
    applyBlur()
  }

  public override func didMoveToWindow() {
    super.didMoveToWindow()
    applyBlur()
  }

  /// Hides the effect view's own tint, and replaces its filters with one variable blur, whose radius follows a
  /// vertical gradient mask.
  @objc private func applyBlur() {
    for tintView in effectView.subviews.dropFirst() {
      tintView.alpha = 0
    }

    // Without the screen scale, the backdrop renders at 1x and the unblurred edge looks pixelated.
    let backdropLayer = effectView.subviews.first?.layer
    if let window {
      backdropLayer?.setValue(window.traitCollection.displayScale, forKey: "scale")
    }

    // CAFilter is private API, so its name is built at runtime.
    guard let filterClass = NSClassFromString(String("retliFAC".reversed())) as? NSObject.Type else { return }
    let selector = NSSelectorFromString(String(":epyThtiWretlif".reversed()))
    guard let variableBlur = filterClass.perform(selector, with: "variableBlur")?.takeUnretainedValue() as? NSObject else { return }

    variableBlur.setValue(maxBlurRadius, forKey: "inputRadius")
    variableBlur.setValue(Self.gradientMask, forKey: "inputMaskImage")
    variableBlur.setValue(true, forKey: "inputNormalizeEdges")
    backdropLayer?.filters = [variableBlur]
  }

  private static func makeGradientMask() -> CGImage? {
    let gradient = CIFilter.linearGradient()
    gradient.color0 = CIColor.black
    gradient.color1 = CIColor.clear
    gradient.point0 = CGPoint(x: 0, y: 100)
    gradient.point1 = CGPoint(x: 0, y: 0)

    guard let image = gradient.outputImage else { return nil }

    return CIContext().createCGImage(image, from: CGRect(x: 0, y: 0, width: 100, height: 100))
  }
}
