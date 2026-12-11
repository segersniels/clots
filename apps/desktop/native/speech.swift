// Turns speech into text on this Mac with Apple's SpeechAnalyzer, for voice input in the composer.
// The app runs it with one command and reads one JSON line from stdout:
//
//   clots-speech available                      -> {"value":"en-US,nl-NL,..."}
//   clots-speech prepare <locale>               -> {"value":"nl-NL"}  (the locale that it resolved)
//   clots-speech transcribe <locale> <wav-path> -> {"value":"..."}    (the text)
//
// The exit code tells the app what failed: 2 for a language without a model, 3 when this Mac has no
// speech transcription. Each failure writes one line to stderr. It needs macOS 26 or later.
//
// Adapted from t3code (MIT, T3 Tools Inc.), which adapted AppleTranscriptionImpl.swift from
// @react-native-ai/apple (MIT, Callstack).

import AVFoundation
import Foundation
import Speech

private enum ExitCode: Int32 {
  case failure = 1
  case unsupportedLocale = 2
  case unavailable = 3
  case usage = 64
}

private enum Failure: LocalizedError {
  case unavailable
  case unsupportedLocale(String)
  case unknownAssetStatus

  var errorDescription: String? {
    switch self {
    case .unavailable: return "Speech transcription is not available."
    case .unsupportedLocale(let locale): return "The language is not supported: \(locale)"
    case .unknownAssetStatus: return "The speech model has an unknown status."
    }
  }
}

@main
struct ClotsSpeech {
  static func main() async {
    let arguments = Array(CommandLine.arguments.dropFirst())

    do {
      switch (arguments.first, arguments.count) {
      case ("available", 1):
        try write(try await supportedLocales().joined(separator: ","))
      case ("prepare", 2):
        try write(try await prepare(arguments[1]))
      case ("transcribe", 3):
        try write(try await transcribe(arguments[1], file: URL(fileURLWithPath: arguments[2])))
      default:
        fail(.usage, "Unknown command.")
      }
    } catch let failure as Failure {
      switch failure {
      case .unsupportedLocale: fail(.unsupportedLocale, failure.localizedDescription)
      case .unavailable: fail(.unavailable, failure.localizedDescription)
      case .unknownAssetStatus: fail(.failure, failure.localizedDescription)
      }
    } catch {
      fail(.failure, error.localizedDescription)
    }
  }

  private static func write(_ value: String) throws {
    FileHandle.standardOutput.write(try JSONSerialization.data(withJSONObject: ["value": value]))
  }

  private static func fail(_ code: ExitCode, _ message: String) -> Never {
    FileHandle.standardError.write(Data((message + "\n").utf8))
    exit(code.rawValue)
  }

  private static func requireAvailable() throws {
    guard SpeechTranscriber.isAvailable else {
      throw Failure.unavailable
    }
  }

  private static func supportedLocales() async throws -> [String] {
    try requireAvailable()

    return await SpeechTranscriber.supportedLocales.map { $0.identifier(.bcp47) }
  }

  private static func makeTranscriber(for locale: Locale) -> SpeechTranscriber {
    let preset = SpeechTranscriber.Preset.timeIndexedTranscriptionWithAlternatives

    return SpeechTranscriber(
      locale: locale,
      transcriptionOptions: preset.transcriptionOptions,
      reportingOptions: preset.reportingOptions.subtracting([.alternativeTranscriptions]),
      attributeOptions: preset.attributeOptions
    )
  }

  /// Finds the model for the language and downloads it the first time, which can take minutes.
  private static func prepare(_ identifier: String) async throws -> String {
    try requireAvailable()

    guard
      let locale = await SpeechTranscriber.supportedLocale(
        equivalentTo: Locale(identifier: identifier))
    else {
      throw Failure.unsupportedLocale(identifier)
    }

    let transcriber = makeTranscriber(for: locale)

    switch await AssetInventory.status(forModules: [transcriber]) {
    case .installed:
      break
    case .supported, .downloading:
      if let request = try await AssetInventory.assetInstallationRequest(supporting: [transcriber]) {
        try await request.downloadAndInstall()
      }
    case .unsupported:
      throw Failure.unsupportedLocale(identifier)
    @unknown default:
      throw Failure.unknownAssetStatus
    }

    return locale.identifier(.bcp47)
  }

  private static func transcribe(_ identifier: String, file: URL) async throws -> String {
    try requireAvailable()

    let audioFile = try AVAudioFile(forReading: file)
    let transcriber = makeTranscriber(for: Locale(identifier: identifier))
    let analyzer = SpeechAnalyzer(modules: [transcriber])
    let collector = Task { () throws -> [String] in
      var texts: [String] = []

      for try await result in transcriber.results where result.isFinal {
        let text = String(result.text.characters).trimmingCharacters(in: .whitespacesAndNewlines)

        if !text.isEmpty {
          texts.append(text)
        }
      }

      return texts
    }

    do {
      if let lastSampleTime = try await analyzer.analyzeSequence(from: audioFile) {
        try await analyzer.finalizeAndFinish(through: lastSampleTime)
      } else {
        await analyzer.cancelAndFinishNow()
      }

      return try await collector.value.joined(separator: " ")
    } catch {
      collector.cancel()
      await analyzer.cancelAndFinishNow()
      _ = try? await collector.value
      throw error
    }
  }
}
