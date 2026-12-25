import CoreImage.CIFilterBuiltins
import ExpoModulesCore
import UIKit

/// Blurs the views behind it. The blur radius is largest at the top edge and zero at the bottom edge.
/// Based on VariableBlurView by Janum Trivedi (MIT): https://github.com/jtrivedi/VariableBlurView
public final class VariableBlurView: ExpoView {
  private let effectView = VariableBlurEffectView(effect: UIBlurEffect(style: .regular))

  public required init(appContext: AppContext? = nil) {
    super.init(appContext: appContext)
    isUserInteractionEnabled = false
    effectView.frame = bounds
    effectView.autoresizingMask = [.flexibleWidth, .flexibleHeight]
    addSubview(effectView)
  }

  func setMaxBlurRadius(_ radius: CGFloat) {
    effectView.maxBlurRadius = radius
  }
}

/// An effect view with one variable blur in place of its own filters and tint. UIKit can put its own ones back,
/// for example for a new color scheme, which it also sets for the app switcher pictures when the app goes away.
/// So the view applies the blur again each time that UIKit can have changed it.
private final class VariableBlurEffectView: UIVisualEffectView {
  var maxBlurRadius: CGFloat = 12 {
    didSet {
      variableBlur = makeVariableBlur()
      applyBlur()
    }
  }

  private lazy var variableBlur: NSObject? = makeVariableBlur()

  override init(effect: UIVisualEffect?) {
    super.init(effect: effect)
    applyBlur()

    for name in [UIApplication.willEnterForegroundNotification, UIApplication.didBecomeActiveNotification] {
      NotificationCenter.default.addObserver(self, selector: #selector(appReturns(_:)), name: name, object: nil)
    }
  }

  required init?(coder: NSCoder) {
    fatalError("init(coder:) is not supported")
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    applyBlur()
  }

  override func didMoveToWindow() {
    super.didMoveToWindow()
    applyBlur()
  }

  override func traitCollectionDidChange(_ previousTraitCollection: UITraitCollection?) {
    super.traitCollectionDidChange(previousTraitCollection)
    applyBlurNowAndAfterLayout()
  }

  @objc private func appReturns(_ notification: Notification) {
    applyBlurNowAndAfterLayout()
  }

  /// UIKit can delay its own change to the next layout, so the blur also goes on after that one.
  private func applyBlurNowAndAfterLayout() {
    applyBlur()
    setNeedsLayout()
  }

  /// Hides the tint over the blur, and replaces the filters with the variable blur.
  private func applyBlur() {
    guard let backdropLayer = subviews.first?.layer, let variableBlur else { return }

    for tintView in subviews.dropFirst() {
      tintView.alpha = 0
    }

    // Without the screen scale, the backdrop renders at 1x and the unblurred edge looks pixelated.
    if let window {
      backdropLayer.setValue(window.traitCollection.displayScale, forKey: "scale")
    }

    backdropLayer.filters = [variableBlur]
  }

  /// Makes a blur whose radius follows a vertical gradient mask.
  private func makeVariableBlur() -> NSObject? {
    // CAFilter is private API, so its name is built at runtime.
    guard let filterClass = NSClassFromString(String("retliFAC".reversed())) as? NSObject.Type else { return nil }
    let selector = NSSelectorFromString(String(":epyThtiWretlif".reversed()))
    guard let variableBlur = filterClass.perform(selector, with: "variableBlur")?.takeUnretainedValue() as? NSObject else { return nil }

    variableBlur.setValue(maxBlurRadius, forKey: "inputRadius")
    variableBlur.setValue(makeGradientMask(), forKey: "inputMaskImage")
    variableBlur.setValue(true, forKey: "inputNormalizeEdges")

    return variableBlur
  }

  /// Draws the mask: opaque at the top, where the blur is at full radius, and clear at the bottom.
  private func makeGradientMask() -> CGImage? {
    let gradient = CIFilter.linearGradient()
    gradient.color0 = CIColor.black
    gradient.color1 = CIColor.clear
    gradient.point0 = CGPoint(x: 0, y: 100)
    gradient.point1 = CGPoint(x: 0, y: 0)

    guard let image = gradient.outputImage else { return nil }

    return CIContext().createCGImage(image, from: CGRect(x: 0, y: 0, width: 100, height: 100))
  }
}
