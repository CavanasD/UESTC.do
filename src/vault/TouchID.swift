import CryptoKit
import Foundation
import LocalAuthentication

private typealias DeviceKey = SecureEnclave.P256.KeyAgreement.PrivateKey
private struct Envelope: Codable {
  let device: Data
  let peer: Data
  let sealed: Data
}

private enum Failure: Error { case invalid }

// The stored device representation can only be used by this Secure Enclave.
// Its private operation is gated by the fingerprints enrolled at setup.
private func wrappingKey(
  _ device: DeviceKey, _ peer: P256.KeyAgreement.PublicKey, _ scope: Data
) throws -> SymmetricKey {
  let secret = try device.sharedSecretFromKeyAgreement(with: peer)
  return secret.hkdfDerivedSymmetricKey(
    using: SHA256.self, salt: scope, sharedInfo: Data("UESTC.do/TouchID/v1".utf8),
    outputByteCount: 32)
}

private func protect(_ data: Data, scope: Data, context: LAContext) throws -> Data {
  guard data.count == 32,
    let access = SecAccessControlCreateWithFlags(
      nil, kSecAttrAccessibleWhenUnlockedThisDeviceOnly,
      [.privateKeyUsage, .biometryCurrentSet], nil)
  else { throw Failure.invalid }
  let device = try DeviceKey(accessControl: access, authenticationContext: context)
  let peer = P256.KeyAgreement.PrivateKey().publicKey
  let key = try wrappingKey(device, peer, scope)
  guard let sealed = try AES.GCM.seal(data, using: key, authenticating: scope).combined
  else { throw Failure.invalid }
  return try JSONEncoder().encode(
    Envelope(
      device: device.dataRepresentation, peer: peer.x963Representation, sealed: sealed))
}

private func recover(_ data: Data, scope: Data, context: LAContext) throws -> Data {
  let box = try JSONDecoder().decode(Envelope.self, from: data)
  let device = try DeviceKey(dataRepresentation: box.device, authenticationContext: context)
  let peer = try P256.KeyAgreement.PublicKey(x963Representation: box.peer)
  let sealed = try AES.GCM.SealedBox(combined: box.sealed)
  guard sealed.ciphertext.count == 32 else { throw Failure.invalid }
  let key = try wrappingKey(device, peer, scope)
  return try AES.GCM.open(sealed, using: key, authenticating: scope)
}

private func run() throws {
  let context = LAContext()
  defer { context.invalidate() }
  guard CommandLine.arguments.count == 2, SecureEnclave.isAvailable,
    context.canEvaluatePolicy(.deviceOwnerAuthenticationWithBiometrics, error: nil),
    context.biometryType == .touchID
  else { throw Failure.invalid }
  let op = CommandLine.arguments[1]
  if op == "check" { return }
  context.localizedFallbackTitle = ""
  switch op {
  case "enable": context.localizedReason = "为 UESTC.do 密码库启用触控 ID"
  case "unlock": context.localizedReason = "解锁 UESTC.do 密码库"
  case "fill": context.localizedReason = "在 UESTC.do 中填充本次登录信息"
  default: throw Failure.invalid
  }
  let limit = 32 + 16_384
  var input = Data(capacity: limit + 1)
  defer { input.resetBytes(in: input.indices) }
  while input.count <= limit {
    var part = FileHandle.standardInput.readData(ofLength: limit + 1 - input.count)
    if part.isEmpty { break }
    input.append(part)
    part.resetBytes(in: part.indices)
  }
  guard input.count > 32, input.count <= limit else { throw Failure.invalid }
  let scope = Data(input.prefix(32))
  var payload = Data(input.dropFirst(32))
  defer { payload.resetBytes(in: payload.indices) }
  var output =
    try op == "enable"
    ? protect(payload, scope: scope, context: context)
    : recover(payload, scope: scope, context: context)
  defer { output.resetBytes(in: output.indices) }
  try FileHandle.standardOutput.write(contentsOf: output)
}

do {
  try run()
} catch let error as LAError
  where [.userCancel, .appCancel, .systemCancel, .authenticationFailed].contains(error.code)
{
  exit(2)
} catch let error as NSError
  where error.domain == NSOSStatusErrorDomain && error.code == errSecUserCanceled
{
  exit(2)
} catch {
  exit(1)
}
