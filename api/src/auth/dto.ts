import { ApiProperty } from '@nestjs/swagger'
import { Transform } from 'class-transformer'
import { IsEmail, IsNotEmpty, IsString, Length, MaxLength, MinLength } from 'class-validator'
import { Role } from '../generated/prisma/enums.js'

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value)
const normalizeEmail = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim().toLowerCase() : value)

const PASSWORD_MIN = 'A senha precisa ter pelo menos 8 caracteres.'
const PASSWORD_MAX = 'A senha pode ter no máximo 128 caracteres.'
const EMAIL_INVALID = 'Digite um e-mail válido.'

export class EmailInput {
  @ApiProperty({ example: 'cliente@exemplo.com' })
  @Transform(normalizeEmail)
  @IsEmail({}, { message: EMAIL_INVALID })
  @MaxLength(254, { message: EMAIL_INVALID })
  email: string
}

export class RegisterInput extends EmailInput {
  @ApiProperty({ minLength: 8, maxLength: 128 })
  @IsString()
  @MinLength(8, { message: PASSWORD_MIN })
  @MaxLength(128, { message: PASSWORD_MAX })
  password: string

  @ApiProperty({ example: 'Maria Silva' })
  @Transform(trim)
  @IsString()
  @Length(2, 120, { message: 'Digite seu nome (2 a 120 caracteres).' })
  fullName: string
}

export class LoginInput extends EmailInput {
  @ApiProperty()
  @IsString()
  @IsNotEmpty({ message: 'Digite sua senha.' })
  @MaxLength(128, { message: PASSWORD_MAX })
  password: string
}

export class RefreshInput {
  @ApiProperty({ description: 'Refresh token mais recente. Cada um vale para uma única troca.' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(128)
  refreshToken: string
}

export class TokenInput {
  @ApiProperty({ description: 'Token recebido por e-mail.' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(128)
  token: string
}

export class ResetPasswordInput extends TokenInput {
  @ApiProperty({ minLength: 8, maxLength: 128 })
  @IsString()
  @MinLength(8, { message: PASSWORD_MIN })
  @MaxLength(128, { message: PASSWORD_MAX })
  password: string
}

export class ChangePasswordInput {
  @ApiProperty()
  @IsString()
  @MaxLength(128, { message: PASSWORD_MAX })
  currentPassword: string

  @ApiProperty({ minLength: 8, maxLength: 128 })
  @IsString()
  @MinLength(8, { message: PASSWORD_MIN })
  @MaxLength(128, { message: PASSWORD_MAX })
  newPassword: string
}

export class DeleteAccountInput {
  @ApiProperty({ minLength: 8, maxLength: 128, description: 'Confirme sua senha atual para excluir a conta.' })
  @IsString()
  @MinLength(8, { message: PASSWORD_MIN })
  @MaxLength(128, { message: PASSWORD_MAX })
  currentPassword: string
}

export class UserDto {
  @ApiProperty({ format: 'uuid' }) id: string
  @ApiProperty() email: string
  @ApiProperty() fullName: string
  @ApiProperty({ enum: Role }) role: Role
}

export class TokenPairDto {
  @ApiProperty({ description: 'JWT para o header Authorization.' }) accessToken: string
  @ApiProperty({ description: 'Guarde em armazenamento seguro e substitua a cada renovação.' }) refreshToken: string
  @ApiProperty({ example: 900, description: 'Validade do access token, em segundos.' }) expiresIn: number
  @ApiProperty({ example: 'Bearer' }) tokenType: string
}

export class LoginDto extends TokenPairDto {
  @ApiProperty({ type: UserDto }) user: UserDto
}

export class MessageDto {
  @ApiProperty() message: string
}

export class SessionDto {
  @ApiProperty({ format: 'uuid' }) id: string
  @ApiProperty({ nullable: true, type: String }) userAgent: string | null
  @ApiProperty({ nullable: true, type: String }) ip: string | null
  @ApiProperty() createdAt: Date
  @ApiProperty() lastUsedAt: Date
  @ApiProperty({ description: 'É a sessão que fez esta chamada.' }) current: boolean
}
