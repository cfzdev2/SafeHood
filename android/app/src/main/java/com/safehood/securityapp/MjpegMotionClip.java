package com.safehood.securityapp;

import java.io.IOException;
import java.nio.ByteBuffer;
import java.util.List;
import org.jcodec.api.SequenceEncoder;
import org.jcodec.common.io.ByteBufferSeekableByteChannel;
import org.jcodec.common.model.ColorSpace;
import org.jcodec.common.model.Picture;
import org.jcodec.common.model.Rational;

/** Builds a silent H.264 clip from the preview's bounded, time-stamped RGB samples. */
final class MjpegMotionClip {
  static byte[] encode(int width, int height, List<byte[]> frames, List<Integer> times)
      throws IOException {
    if (frames.size() < 3 || frames.size() != times.size() || times.get(0) != 0) {
      throw new IllegalArgumentException("Invalid frame sequence");
    }
    int last = times.size() - 1;
    int duration = times.get(last);
    if (duration < 1000 || duration > 3500 || width < 2 || height < 2 ||
        width > 320 || height > 320 || (width | height) % 2 != 0) {
      throw new IllegalArgumentException("Invalid clip dimensions or timing");
    }
    var out = ByteBufferSeekableByteChannel.writeToByteBuffer(ByteBuffer.allocate(2 * 1024 * 1024));
    var encoder = SequenceEncoder.createWithFps(out, Rational.R(4, 1));
    Picture picture = Picture.create(width, height, ColorSpace.RGB);
    byte[] rgb = picture.getPlaneData(0);
    int index = 0;
    for (int tick = 0; tick < duration + 250; tick += 250) {
      while (index < last && times.get(index + 1) <= tick) index++;
      byte[] rgba = frames.get(index);
      for (int src = 0, dest = 0; dest < rgb.length; src += 4) {
        rgb[dest++] = (byte) (rgba[src] - 128);
        rgb[dest++] = (byte) (rgba[src + 1] - 128);
        rgb[dest++] = (byte) (rgba[src + 2] - 128);
      }
      encoder.encodeNativeFrame(picture);
    }
    encoder.finish();
    ByteBuffer contents = out.getContents();
    byte[] mp4 = new byte[contents.remaining()];
    contents.get(mp4);
    return mp4;
  }
}
