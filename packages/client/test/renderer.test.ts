import { describe, expect, it, vi } from 'vitest';
import { getGameContext, WebGLContextError } from '../src/renderer';

const gl = { isContextLost: () => false };

describe('创建 WebGL 2 画布', () => {
  it('设备接受首选画质时只创建一次上下文', () => {
    const getContext = vi.fn().mockReturnValue(gl);
    expect(getGameContext({ getContext } as unknown as HTMLCanvasElement, false)).toBe(gl);
    expect(getContext).toHaveBeenCalledExactlyOnceWith('webgl2', { alpha: false, antialias: true, powerPreference: 'high-performance' });
  });

  it.each([false, true])('首选参数被拒绝时用默认 GPU 和单采样重试，保留透明度 %s', alpha => {
    const getContext = vi.fn().mockReturnValueOnce(null).mockReturnValue(gl);
    expect(getGameContext({ getContext } as unknown as HTMLCanvasElement, alpha)).toBe(gl);
    expect(getContext).toHaveBeenNthCalledWith(2, 'webgl2', { alpha, antialias: false, powerPreference: 'default' });
  });

  it('同时处理抛出异常和已丢失的上下文，两次均不可用才报告图形错误', () => {
    const getContext = vi.fn().mockImplementationOnce(() => { throw new Error('画布受限'); })
      .mockReturnValue({ isContextLost: () => true });
    expect(() => getGameContext({ getContext } as unknown as HTMLCanvasElement, true)).toThrow(WebGLContextError);
    expect(getContext).toHaveBeenCalledTimes(2);
  });
});
