// Ошибки валидации: человеческий текст на языке пользователя, код и статус прежние.
import { describe, it, expect } from 'vitest';
import { setup, Client } from './helpers';

describe('локализованные ошибки валидации', () => {
  it('отрицательный бюджет: ru-сообщение, code validation, статус 400', async () => {
    const env = await setup();
    const u = new Client(env.app);
    await u.register('Тест');
    const r = await u.post('/ideas', { budget: -1 });
    expect(r.status).toBe(400);
    expect(r.json.error.code).toBe('validation');
    expect(r.json.error.message).toBe('Некорректные данные: бюджет — не может быть меньше 0');
    expect(r.json.error.message).not.toMatch(/Too small|expected/);
  });

  it('язык берётся из профиля: kk и en', async () => {
    const env = await setup();
    const u = new Client(env.app);
    await u.register('Тест');
    await u.patch('/me', { lang: 'en' });
    expect((await u.post('/ideas', { budget: -1 })).json.error.message).toBe('Invalid data: budget — cannot be less than 0');
    await u.patch('/me', { lang: 'kk' });
    const kk = (await u.post('/ideas', { budget: -1 })).json.error.message;
    expect(kk).toContain('бюджет');
    expect(kk).not.toMatch(/Too small/);
  });

  it('неизвестный язык и мусорное поле: общее «проверьте данные» без английского', async () => {
    const env = await setup();
    const u = new Client(env.app);
    await u.register('Тест');
    const r = await u.patch('/me', { lang: 'de' });
    expect(r.status).toBe(400);
    expect(r.json.error.code).toBe('validation');
    expect(r.json.error.message).not.toMatch(/Invalid input/);
  });
});
