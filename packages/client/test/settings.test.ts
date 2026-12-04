import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, loadSettings, saveSettings } from '../src/settings';

function storage() {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value); },
  };
}

describe('本机游戏设置', () => {
  it('沿用旧静音偏好，新设置与恢复默认都能跨登录保存', () => {
    const local = storage();
    local.setItem('mmo25d.muted', '1');
    local.setItem('mmo25d.session', '登录状态');
    expect(loadSettings(local)).toEqual({ ...DEFAULT_SETTINGS, muted: true });
    const settings = { muted: false, volume: 24, quality: 'low', hudScale: 115, showStats: false, autoRetaliate: false } as const;
    saveSettings(settings, local);
    expect(loadSettings(local)).toEqual(settings);
    saveSettings(DEFAULT_SETTINGS, local);
    expect(loadSettings(local)).toEqual(DEFAULT_SETTINGS);
    expect(local.getItem('mmo25d.session')).toBe('登录状态');
  });

  it('另一个标签页的旧值不会覆盖已保存的音量', () => {
    const local = storage();
    local.setItem('mmo25d.settings', '{"quality":"high","volume":100}');
    saveSettings({ volume: 63 }, local);
    saveSettings({ hudScale: 85 }, local);
    expect(loadSettings(local)).toEqual({ ...DEFAULT_SETTINGS, quality: 'high', volume: 63, hudScale: 85 });
  });

  it('独立校验每个选项，损坏的设置仍可读取旧音效开关', () => {
    const local = storage();
    local.setItem('mmo25d.settings', '{"quality":"medium","volume":134,"hudScale":-1,"showStats":false,"muted":"1"}');
    expect(loadSettings(local)).toEqual({ ...DEFAULT_SETTINGS, showStats: false });
    local.setItem('mmo25d.muted', '1');
    local.setItem('mmo25d.settings', '{');
    expect(loadSettings(local)).toEqual({ ...DEFAULT_SETTINGS, muted: true });
  });

  it('禁用存储时仍能读取默认值与应用本次修改', () => {
    const denied = () => { throw new Error('存储不可用'); };
    expect(loadSettings({ getItem: denied })).toEqual(DEFAULT_SETTINGS);
    expect(() => saveSettings({ volume: 0 }, { setItem: denied })).not.toThrow();
  });

  it('旧设置默认开启反击，只接受布尔偏好，并与其他标签页的设置独立保存', () => {
    const local = storage();
    local.setItem('mmo25d.settings', '{"volume":42,"autoRetaliate":"false"}');
    expect(loadSettings(local)).toMatchObject({ volume: 42, autoRetaliate: true });
    saveSettings({ autoRetaliate: false }, local);
    saveSettings({ volume: 70 }, local);
    expect(loadSettings(local)).toMatchObject({ volume: 70, autoRetaliate: false });
  });
});
