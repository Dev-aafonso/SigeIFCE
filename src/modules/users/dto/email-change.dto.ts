import { IsEmail, IsString, Matches, MaxLength, MinLength } from 'class-validator';

export class RequestEmailChangeDto {
  @IsEmail()
  @MaxLength(254)
  newEmail!: string;

  @IsString()
  @MinLength(1)
  currentPassword!: string;
}

export class ConfirmEmailChangeDto {
  @Matches(/^[A-Za-z0-9_-]{43}$/)
  token!: string;
}
