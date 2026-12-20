import ExpoModulesCore

public class VariableBlurModule: Module {
  public func definition() -> ModuleDefinition {
    Name("VariableBlur")

    View(VariableBlurView.self) {
      Prop("maxBlurRadius") { (view: VariableBlurView, radius: Double) in
        view.setMaxBlurRadius(CGFloat(radius))
      }
    }
  }
}
