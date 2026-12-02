import { IsEmail, IsString, Matches, MaxLength, MinLength } from 'class-validator';
import { NEW_PASSWORD_LENGTH_MESSAGE, NEW_PASSWORD_MIN_LENGTH, PASSWORD_MAX_LENGTH } from '../password-policy';

export class RequestPasswordRecoveryDto {
  @IsEmail()
  @MaxLength(254)
  email!: string;
}

export class ResetPasswordDto {
  @Matches(/^[A-Za-z0-9_-]{43}$/)
  token!: string;

  @IsString()
  @MinLength(NEW_PASSWORD_MIN_LENGTH, { message: NEW_PASSWORD_LENGTH_MESSAGE })
  @MaxLength(PASSWORD_MAX_LENGTH)
  password!: string;

  @IsString()
  @MinLength(NEW_PASSWORD_MIN_LENGTH, { message: NEW_PASSWORD_LENGTH_MESSAGE })
  @MaxLength(PASSWORD_MAX_LENGTH)
  passwordConfirmation!: string;
}
