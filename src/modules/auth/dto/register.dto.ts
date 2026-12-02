import {
  IsEmail,
  IsIn,
  IsOptional,
  IsNotEmpty,
  IsString,
  MaxLength,
  MinLength,
} from 'class-validator';

import { Match } from './match.decorator';
import { NEW_PASSWORD_LENGTH_MESSAGE, NEW_PASSWORD_MIN_LENGTH, PASSWORD_MAX_LENGTH } from '../password-policy';

export class RegisterDto {
  @IsOptional() @IsIn(["ADMIN", "PROFESSOR", "ALUNO"]) role?: "ADMIN" | "PROFESSOR" | "ALUNO";
  @IsOptional() @IsString() @MaxLength(128) managerCode?: string;
  @IsOptional() @IsString() @MaxLength(128) professorCode?: string;
  @IsString()
  @IsNotEmpty()
  @MinLength(2)
  @MaxLength(100)
  name!: string;

  @IsEmail()
  email!: string;

  @IsString()
  @MinLength(NEW_PASSWORD_MIN_LENGTH, { message: NEW_PASSWORD_LENGTH_MESSAGE })
  @MaxLength(PASSWORD_MAX_LENGTH)
  password!: string;

  @IsString()
  @MaxLength(PASSWORD_MAX_LENGTH)
  @Match('password', {
    message: 'As senhas não coincidem.',
  })
  passwordConfirmation!: string;
}
