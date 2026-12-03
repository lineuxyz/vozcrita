// Prints, as one JSON array, the processes currently capturing audio input:
//   [{"pid": 1234, "identifier": "us.zoom.xos"}]
// Vozcrita runs it every few seconds to notice calls. It only reads the list
// of audio clients that Core Audio publishes; it never opens the microphone.
// Requires macOS 14.2 or newer (the per-process audio API).

import CoreAudio
import Foundation

func propertyAddress(_ selector: AudioObjectPropertySelector) -> AudioObjectPropertyAddress {
  AudioObjectPropertyAddress(
    mSelector: selector,
    mScope: kAudioObjectPropertyScopeGlobal,
    mElement: kAudioObjectPropertyElementMain
  )
}

func audioProcessObjects() -> [AudioObjectID] {
  var address = propertyAddress(kAudioHardwarePropertyProcessObjectList)
  let system = AudioObjectID(kAudioObjectSystemObject)
  var byteCount: UInt32 = 0
  guard AudioObjectGetPropertyDataSize(system, &address, 0, nil, &byteCount) == noErr else { return [] }

  var objects = [AudioObjectID](repeating: 0, count: Int(byteCount) / MemoryLayout<AudioObjectID>.size)
  guard AudioObjectGetPropertyData(system, &address, 0, nil, &byteCount, &objects) == noErr else { return [] }
  return objects
}

func isCapturingInput(_ object: AudioObjectID) -> Bool {
  var address = propertyAddress(kAudioProcessPropertyIsRunningInput)
  var value: UInt32 = 0
  var byteCount = UInt32(MemoryLayout<UInt32>.size)
  let status = AudioObjectGetPropertyData(object, &address, 0, nil, &byteCount, &value)
  return status == noErr && value == 1
}

func processIdentifier(_ object: AudioObjectID) -> pid_t? {
  var address = propertyAddress(kAudioProcessPropertyPID)
  var value: pid_t = 0
  var byteCount = UInt32(MemoryLayout<pid_t>.size)
  let status = AudioObjectGetPropertyData(object, &address, 0, nil, &byteCount, &value)
  return status == noErr ? value : nil
}

func bundleIdentifier(_ object: AudioObjectID) -> String? {
  var address = propertyAddress(kAudioProcessPropertyBundleID)
  var value: Unmanaged<CFString>?
  var byteCount = UInt32(MemoryLayout<Unmanaged<CFString>?>.size)
  let status = AudioObjectGetPropertyData(object, &address, 0, nil, &byteCount, &value)
  guard status == noErr, let text = value?.takeRetainedValue() as String?, !text.isEmpty else { return nil }
  return text
}

func executableName(_ pid: pid_t) -> String? {
  var buffer = [CChar](repeating: 0, count: Int(MAXPATHLEN))
  guard proc_pidpath(pid, &buffer, UInt32(buffer.count)) > 0 else { return nil }
  return URL(fileURLWithPath: String(cString: buffer)).lastPathComponent
}

guard #available(macOS 14.2, *) else {
  FileHandle.standardError.write(Data("mic-users requires macOS 14.2 or newer\n".utf8))
  exit(2)
}

let users: [[String: Any]] = audioProcessObjects().compactMap { object in
  guard isCapturingInput(object), let pid = processIdentifier(object) else { return nil }

  let identifier = bundleIdentifier(object) ?? executableName(pid) ?? "unknown"
  return ["pid": Int(pid), "identifier": identifier]
}

let json = try JSONSerialization.data(withJSONObject: users)
FileHandle.standardOutput.write(json)
FileHandle.standardOutput.write(Data("\n".utf8))
