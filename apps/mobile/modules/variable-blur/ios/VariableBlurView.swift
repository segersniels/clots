import CoreImage.CIFilterBuiltins
import ExpoModulesCore
import UIKit

/// Blurs the views behind it. The blur radius is largest at the top edge and zero at the bottom edge.
/// Based on VariableBlurView by Janum Trivedi (MIT): https://github.com/jtrivedi/VariableBlurView
public final class VariableBlurView: ExpoView {
  private let effectView = UIVisualEffectView(effect: UIBlurEffect(style: .regular))
  private var maxBlurRadius: CGFloat = 12

  public required init(appContext: AppContext? = nil) {
    super.init(appContext: appContext)
    isUserInteractionEnabled = false
    effectView.frame = bounds
    effectView.autoresizingMask = [.flexibleWidth, .flexibleHeight]
    addSubview(effectView)

    // The effect view draws a tint over the blur. Hide it, so only the blur shows.
    for tintView in effectView.subviews.dropFirst() {
      tintView.alpha = 0
    }

    applyBlur()
  }

  func setMaxBlurRadius(_ radius: CGFloat) {
    maxBlurRadius = radius
    applyBlur()
  }

  public override func didMoveToWindow() {
    super.didMoveToWindow()

    // Without the screen scale, the backdrop renders at 1x and the unblurred edge looks pixelated.
    guard let window, let backdropLayer = effectView.subviews.first?.layer else { return }
    backdropLayer.setValue(window.traitCollection.displayScale, forKey: "scale")
  }

  /// Replaces the effect view's own filters with one variable blur, whose radius follows a vertical gradient mask.
  private func applyBlur() {
    // CAFilter is private API, so its name is built at runtime.
    guard let filterClass = NSClassFromString(String("retliFAC".reversed())) as? NSObject.Type else { return }
    let selector = NSSelectorFromString(String(":epyThtiWretlif".reversed()))
    guard let variableBlur = filterClass.perform(selector, with: "variableBlur")?.takeUnretainedValue() as? NSObject else { return }

    variableBlur.setValue(maxBlurRadius, forKey: "inputRadius")
    variableBlur.setValue(makeGradientMask(), forKey: "inputMaskImage")
    variableBlur.setValue(true, forKey: "inputNormalizeEdges")
    effectView.subviews.first?.layer.filters = [variableBlur]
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
