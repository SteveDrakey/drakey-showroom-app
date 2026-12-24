import AVFoundation
import CoreImage
import RealityKit
import UIKit

/// The camera's picture, drawn by us and not by RealityKit, which now and then leaves it black behind the models
/// (Apple's forums, 786543 and 814818). It goes under a 3D view with nothing behind its models.
final class CameraPicture: UIView {
  private let picture = AVSampleBufferDisplayLayer()
  private var last: CVPixelBuffer?

  override init(frame: CGRect) {
    super.init(frame: frame)
    isUserInteractionEnabled = false
    clipsToBounds = true
    backgroundColor = .black
    picture.videoGravity = .resizeAspectFill   // as ARKit fits it, so the models stay where they stand
    layer.addSublayer(picture)
  }
  required init?(coder: NSCoder) { fatalError() }

  /// The camera's own picture is the right way up with the phone on its side, buttons to the right.
  private var way: UIInterfaceOrientation { window?.windowScene?.interfaceOrientation ?? .portrait }

  override func layoutSubviews() {
    super.layoutSubviews()
    let turn: CGFloat = switch way {
      case .landscapeRight: 0
      case .landscapeLeft: .pi
      case .portraitUpsideDown: -.pi / 2
      default: .pi / 2
    }
    CATransaction.begin()
    CATransaction.setDisableActions(true)
    picture.bounds = CGRect(origin: .zero, size: way.isLandscape ? bounds.size : CGSize(width: bounds.height, height: bounds.width))
    picture.position = CGPoint(x: bounds.midX, y: bounds.midY)
    picture.setAffineTransform(CGAffineTransform(rotationAngle: turn))
    CATransaction.commit()
  }

  func show(_ frame: CVPixelBuffer) {
    last = frame
    var kind: CMVideoFormatDescription?, sample: CMSampleBuffer?
    CMVideoFormatDescriptionCreateForImageBuffer(allocator: nil, imageBuffer: frame, formatDescriptionOut: &kind)
    guard let kind else { return }
    var now = CMSampleTimingInfo(duration: .invalid, presentationTimeStamp: CMTime(seconds: CACurrentMediaTime(), preferredTimescale: 1_000_000), decodeTimeStamp: .invalid)
    CMSampleBufferCreateReadyWithImageBuffer(allocator: nil, imageBuffer: frame, formatDescription: kind, sampleTiming: &now, sampleBufferOut: &sample)
    guard let sample else { return }
    // there's no clock to keep to: each goes up as it comes
    if let notes = CMSampleBufferGetSampleAttachmentsArray(sample, createIfNecessary: true) as? [NSMutableDictionary] {
      notes.first?[kCMSampleAttachmentKey_DisplayImmediately] = true
    }
    let screen = picture.sampleBufferRenderer
    if screen.status == .failed || screen.requiresFlushToResumeDecoding { screen.flush() }
    screen.enqueue(sample)
  }

  /// The last one, to go behind the models in a picture to share.
  func draw() {
    guard let last else { return }
    let side: CGImagePropertyOrientation = switch way {
      case .landscapeRight: .up
      case .landscapeLeft: .down
      case .portraitUpsideDown: .left
      default: .right
    }
    let p = CIImage(cvPixelBuffer: last).oriented(side)
    guard let flat = CIContext().createCGImage(p, from: p.extent) else { return }
    let k = max(bounds.width / p.extent.width, bounds.height / p.extent.height), size = CGSize(width: p.extent.width * k, height: p.extent.height * k)
    UIImage(cgImage: flat).draw(in: CGRect(x: bounds.midX - size.width / 2, y: bounds.midY - size.height / 2, width: size.width, height: size.height))
  }

  // MARK: is it black?

  /// How much of what the camera sees is dark, 0 to 1.
  static func dark(_ frame: CVPixelBuffer) -> Float {
    CVPixelBufferLockBaseAddress(frame, .readOnly)
    defer { CVPixelBufferUnlockBaseAddress(frame, .readOnly) }
    guard let base = CVPixelBufferGetBaseAddressOfPlane(frame, 0) else { return 1 }
    let light = base.assumingMemoryBound(to: UInt8.self), row = CVPixelBufferGetBytesPerRowOfPlane(frame, 0)
    let w = CVPixelBufferGetWidthOfPlane(frame, 0), h = CVPixelBufferGetHeightOfPlane(frame, 0)
    var n = 0
    for y in 0..<20 { for x in 0..<20 where light[h * (2 * y + 1) / 40 * row + w * (2 * x + 1) / 40] < 24 { n += 1 } }
    return Float(n) / 400
  }

  /// How much of what a view shows on the screen is pure black, 0 to 1.
  static func black(_ view: UIView) -> Float {
    let side = 20
    var dots = [UInt8](repeating: 255, count: side * side * 4), drawn = false
    dots.withUnsafeMutableBytes { bytes in
      guard let c = CGContext(data: bytes.baseAddress, width: side, height: side, bitsPerComponent: 8, bytesPerRow: side * 4, space: CGColorSpaceCreateDeviceRGB(),
                              bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue) else { return }
      UIGraphicsPushContext(c)
      drawn = view.drawHierarchy(in: CGRect(x: 0, y: 0, width: side, height: side), afterScreenUpdates: false)
      UIGraphicsPopContext()
    }
    guard drawn else { return 0 }
    let n = stride(from: 0, to: dots.count, by: 4).filter { dots[$0] < 6 && dots[$0 + 1] < 6 && dots[$0 + 2] < 6 }.count
    return Float(n) / Float(side * side)
  }
}
