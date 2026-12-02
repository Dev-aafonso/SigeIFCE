import { describe, expect, it } from '@jest/globals';
import { validate } from 'class-validator';
import { RegisterDto } from './dto/register.dto';
import { ResetPasswordDto } from './dto/password-recovery.dto';

describe('Política de senhas novas', () => {
  for (const [length, valid] of [[14, false], [15, true], [128, true], [129, false]] as const) {
    it(`valida cadastro e redefinição com ${length} caracteres`, async () => {
      const password = 'x'.repeat(length);
      const results = await Promise.all([
        validate(Object.assign(new RegisterDto(), {
          name: 'Pessoa QA', email: 'qa@example.test', password, passwordConfirmation: password,
        })),
        validate(Object.assign(new ResetPasswordDto(), {
          token: 'a'.repeat(43), password, passwordConfirmation: password,
        })),
      ]);
      for (const errors of results) expect(errors.length === 0).toBe(valid);
    });
  }
});
