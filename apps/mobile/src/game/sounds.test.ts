import type { AudioPlayer } from 'expo-audio';

jest.mock('expo-audio', () => ({
  createAudioPlayer: jest.fn(),
}));
jest.mock('@/assets/sounds/select.wav', () => 'select');
jest.mock('@/assets/sounds/play.wav', () => 'play');
jest.mock('@/assets/sounds/draw.wav', () => 'draw');
jest.mock('@/assets/sounds/turn.wav', () => 'turn');
jest.mock('@/assets/sounds/uno.wav', () => 'uno');
jest.mock('@/assets/sounds/win.wav', () => 'win');
jest.mock('@/assets/sounds/warning.wav', () => 'warning');

interface SoundEnv {
  audio: typeof import('expo-audio');
  sounds: typeof import('@/game/sounds');
  soundStore: typeof import('@/store/sound');
}

function loadSoundEnv(): SoundEnv {
  jest.resetModules();
  const audio = require('expo-audio') as typeof import('expo-audio');
  const sounds = require('@/game/sounds') as typeof import('@/game/sounds');
  const soundStore = require('@/store/sound') as typeof import('@/store/sound');
  return { audio, sounds, soundStore };
}

function makePlayerStub(log?: string[], cue?: string) {
  const name = cue ?? 'player';
  return {
    seekTo: jest.fn(async (_seconds: number) => {
      log?.push(`seek:${name}`);
    }),
    play: jest.fn(() => {
      log?.push(`play:${name}`);
    }),
    pause: jest.fn(),
    remove: jest.fn(),
  };
}

function asAudioPlayer(
  stub: ReturnType<typeof makePlayerStub>,
): AudioPlayer {
  return stub as unknown as AudioPlayer;
}

describe('game/sounds', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('exposes all seven cues and maps each to its own asset', () => {
    const env = loadSoundEnv();
    const sources: unknown[] = [];
    const players: ReturnType<typeof makePlayerStub>[] = [];
    jest
      .mocked(env.audio.createAudioPlayer)
      .mockImplementation((source) => {
        sources.push(source);
        const player = makePlayerStub();
        players.push(player);
        return asAudioPlayer(player);
      });

    expect(env.soundStore.useSoundStore.getState()).toMatchObject({
      muted: false,
      hydrated: false,
    });
    expect(env.sounds.SOUND_CUES).toEqual([
      'select',
      'play',
      'draw',
      'turn',
      'uno',
      'win',
      'warning',
    ]);

    for (const cue of env.sounds.SOUND_CUES) {
      env.sounds.playSound(cue);
    }

    expect(sources).toEqual([
      'select',
      'play',
      'draw',
      'turn',
      'uno',
      'win',
      'warning',
    ]);
    expect(env.audio.createAudioPlayer).toHaveBeenCalledTimes(7);
    for (const player of players) {
      expect(player.seekTo).toHaveBeenCalledTimes(1);
      expect(player.seekTo).toHaveBeenCalledWith(0);
      expect(player.play).toHaveBeenCalledTimes(1);
    }
  });

  it('lazily creates one player per cue and replays with seekTo(0) then play', () => {
    const env = loadSoundEnv();
    const log: string[] = [];
    const create = jest.mocked(env.audio.createAudioPlayer);
    create.mockImplementation((source) => {
      const cue = typeof source === 'string' ? source : String(source);
      return asAudioPlayer(makePlayerStub(log, cue));
    });

    env.sounds.playSound('play');
    env.sounds.playSound('play');
    env.sounds.playSound('draw');

    expect(create).toHaveBeenCalledTimes(2);
    expect(create).toHaveBeenNthCalledWith(1, 'play');
    expect(create).toHaveBeenNthCalledWith(2, 'draw');
    expect(log).toEqual([
      'seek:play',
      'play:play',
      'seek:play',
      'play:play',
      'seek:draw',
      'play:draw',
    ]);
  });

  it('skips playback and player creation while muted and resumes immediately', () => {
    const env = loadSoundEnv();
    const log: string[] = [];
    const player = makePlayerStub(log);
    const create = jest
      .mocked(env.audio.createAudioPlayer)
      .mockImplementation(() => asAudioPlayer(player));

    env.soundStore.useSoundStore.setState({ muted: true });
    for (const cue of env.sounds.SOUND_CUES) {
      env.sounds.playSound(cue);
    }
    expect(create).not.toHaveBeenCalled();
    expect(log).toEqual([]);

    env.soundStore.useSoundStore.setState({ muted: false });
    env.sounds.playSound('select');
    expect(create).toHaveBeenCalledTimes(1);
    expect(log).toEqual(['seek:player', 'play:player']);

    env.soundStore.useSoundStore.setState({ muted: true });
    log.length = 0;
    player.seekTo.mockClear();
    player.play.mockClear();
    env.sounds.playSound('select');
    expect(create).toHaveBeenCalledTimes(1);
    expect(player.seekTo).not.toHaveBeenCalled();
    expect(player.play).not.toHaveBeenCalled();
    expect(log).toEqual([]);

    env.soundStore.useSoundStore.setState({ muted: false });
    env.sounds.playSound('select');
    expect(create).toHaveBeenCalledTimes(1);
    expect(player.seekTo).toHaveBeenCalledTimes(1);
    expect(player.play).toHaveBeenCalledTimes(1);
    expect(log).toEqual(['seek:player', 'play:player']);
  });

  it('never throws and swallows create, seek, and play failures', async () => {
    const env = loadSoundEnv();
    const log: string[] = [];
    const player = makePlayerStub(log);
    const create = jest.mocked(env.audio.createAudioPlayer);

    create.mockReset();
    create.mockImplementationOnce(() => {
      throw new Error('audio unavailable');
    });
    create.mockImplementation(() => asAudioPlayer(player));

    expect(() => env.sounds.playSound('select')).not.toThrow();
    expect(create).toHaveBeenCalledTimes(1);

    expect(() => env.sounds.playSound('select')).not.toThrow();
    expect(create).toHaveBeenCalledTimes(2);
    expect(player.play).toHaveBeenCalledTimes(1);

    player.seekTo.mockRejectedValueOnce(new Error('seek rejected'));
    expect(() => env.sounds.playSound('draw')).not.toThrow();
    await Promise.resolve();
    await Promise.resolve();

    player.seekTo.mockImplementationOnce(() => {
      throw new Error('seek threw');
    });
    expect(() => env.sounds.playSound('turn')).not.toThrow();

    player.play.mockImplementationOnce(() => {
      throw new Error('play threw');
    });
    expect(() => env.sounds.playSound('win')).not.toThrow();

    create.mockImplementationOnce(() => undefined as unknown as AudioPlayer);
    expect(() => env.sounds.playSound('warning')).not.toThrow();
    await Promise.resolve();
  });
});
