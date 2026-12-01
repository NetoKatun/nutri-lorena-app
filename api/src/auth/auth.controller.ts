import { Body, Controller, Delete, Get, HttpCode, Ip, Headers, NotFoundException, Param, Post, Res } from '@nestjs/common'
import { ApiConflictResponse, ApiForbiddenResponse, ApiNoContentResponse, ApiOkResponse, ApiCreatedResponse, ApiOperation, ApiTags, ApiUnauthorizedResponse } from '@nestjs/swagger'
import { Throttle } from '@nestjs/throttler'
import type { Response } from 'express'
import { MINUTE } from '../common/time.js'
import { uuidParam } from '../common/validation.js'
import { AuthService } from './auth.service.js'
import { Authenticated, CurrentUser, Public, type AuthUser } from './decorators.js'
import { ChangePasswordInput, DeleteAccountInput, EmailInput, LoginDto, LoginInput, MessageDto, RefreshInput, RegisterInput, ResetPasswordInput, SessionDto, TokenInput, TokenPairDto, UserDto } from './dto.js'
import { SessionService } from './session.service.js'

const Sensitive = () => Throttle({ default: { limit: 10, ttl: MINUTE } })
const SendsEmail = () => Throttle({ default: { limit: 5, ttl: 5 * MINUTE } })

@ApiTags('Autenticação')
@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly sessions: SessionService,
  ) {}

  @Post('register')
  @Public()
  @SendsEmail()
  @ApiOperation({ summary: 'Criar conta', description: 'Envia um link de confirmação. O login só funciona depois de confirmar o e-mail.' })
  @ApiCreatedResponse({ type: MessageDto })
  @ApiConflictResponse({ description: 'E-mail já cadastrado.' })
  register(@Body() input: RegisterInput) {
    return this.auth.register(input)
  }

  @Post('login')
  @HttpCode(200)
  @Public()
  @Sensitive()
  @ApiOperation({ summary: 'Entrar', description: 'Abre uma sessão e devolve access token + refresh token.' })
  @ApiOkResponse({ type: LoginDto })
  @ApiUnauthorizedResponse({ description: 'E-mail ou senha incorretos.' })
  @ApiForbiddenResponse({ description: 'E-mail ainda não confirmado.' })
  login(@Body() input: LoginInput, @Ip() ip: string, @Headers('user-agent') userAgent?: string) {
    return this.auth.login(input, { ip, userAgent })
  }

  @Post('refresh')
  @HttpCode(200)
  @Public()
  @Throttle({ default: { limit: 30, ttl: MINUTE } })
  @ApiOperation({
    summary: 'Renovar tokens',
    description: 'Troca o refresh token por um novo par. O anterior deixa de valer; reapresentá-lo depois da tolerância encerra a sessão.',
  })
  @ApiOkResponse({ type: TokenPairDto })
  @ApiUnauthorizedResponse({ description: 'Refresh token inválido, expirado ou reutilizado.' })
  refresh(@Body() input: RefreshInput) {
    return this.sessions.refresh(input.refreshToken)
  }

  @Post('logout')
  @HttpCode(204)
  @Public()
  @ApiOperation({ summary: 'Sair', description: 'Encerra a sessão dona do refresh token. Funciona mesmo com o access token vencido.' })
  @ApiNoContentResponse()
  logout(@Body() input: RefreshInput) {
    return this.sessions.revokeByRefreshToken(input.refreshToken)
  }

  @Post('logout-all')
  @HttpCode(204)
  @Authenticated()
  @ApiOperation({ summary: 'Sair de todos os aparelhos' })
  @ApiNoContentResponse()
  logoutAll(@CurrentUser() user: AuthUser) {
    return this.sessions.revokeAll(user.id)
  }

  @Get('me')
  @Authenticated()
  @ApiOperation({ summary: 'Dados da conta', description: 'Use `role === "admin"` para mostrar atalhos do painel.' })
  @ApiOkResponse({ type: UserDto })
  me(@CurrentUser() { id, email, fullName, role }: AuthUser): UserDto {
    return { id, email, fullName, role }
  }

  @Get('me/export')
  @Authenticated()
  @Sensitive()
  @ApiOperation({ summary: 'Exportar os dados da própria conta em JSON' })
  @ApiOkResponse({ description: 'Dados pessoais e histórico da conta, sem hashes de senha ou tokens.' })
  async exportPersonalData(@CurrentUser() user: AuthUser, @Res({ passthrough: true }) response: Response) {
    response.setHeader('Cache-Control', 'private, no-store')
    response.setHeader('Content-Disposition', 'attachment; filename="dados-da-conta.json"')
    return this.auth.exportPersonalData(user.id)
  }

  @Delete('me')
  @HttpCode(204)
  @Authenticated()
  @Sensitive()
  @ApiOperation({ summary: 'Excluir a própria conta', description: 'Exige a senha atual; preserva vendas anonimizadas e impede excluir a última administradora.' })
  @ApiNoContentResponse()
  @ApiConflictResponse({ description: 'A última administradora não pode ser excluída.' })
  deleteAccount(@CurrentUser() user: AuthUser, @Body() input: DeleteAccountInput) {
    return this.auth.deleteAccount(user.id, input.currentPassword)
  }

  @Get('sessions')
  @Authenticated()
  @ApiOperation({ summary: 'Aparelhos conectados' })
  @ApiOkResponse({ type: [SessionDto] })
  async listSessions(@CurrentUser() user: AuthUser): Promise<SessionDto[]> {
    return (await this.sessions.listActive(user.id)).map((s) => ({ ...s, current: s.id === user.sessionId }))
  }

  @Delete('sessions/:id')
  @HttpCode(204)
  @Authenticated()
  @ApiOperation({ summary: 'Desconectar um aparelho' })
  @ApiNoContentResponse()
  async revokeSession(@CurrentUser() user: AuthUser, @Param('id', uuidParam()) id: string) {
    if (!(await this.sessions.revokeOwn(user.id, id))) throw new NotFoundException('Sessão não encontrada.')
  }

  @Post('verify-email')
  @HttpCode(200)
  @Public()
  @Sensitive()
  @ApiOperation({ summary: 'Confirmar e-mail' })
  @ApiOkResponse({ type: MessageDto })
  verifyEmail(@Body() input: TokenInput) {
    return this.auth.verifyEmail(input.token)
  }

  @Post('resend-verification')
  @HttpCode(200)
  @Public()
  @SendsEmail()
  @ApiOperation({ summary: 'Reenviar confirmação de e-mail' })
  @ApiOkResponse({ type: MessageDto })
  resendVerification(@Body() input: EmailInput) {
    return this.auth.resendVerification(input.email)
  }

  @Post('forgot-password')
  @HttpCode(200)
  @Public()
  @SendsEmail()
  @ApiOperation({ summary: 'Pedir nova senha', description: 'A resposta é a mesma exista ou não a conta.' })
  @ApiOkResponse({ type: MessageDto })
  forgotPassword(@Body() input: EmailInput) {
    return this.auth.forgotPassword(input.email)
  }

  @Post('reset-password')
  @HttpCode(200)
  @Public()
  @Sensitive()
  @ApiOperation({ summary: 'Definir nova senha', description: 'Encerra todas as sessões da conta.' })
  @ApiOkResponse({ type: MessageDto })
  resetPassword(@Body() input: ResetPasswordInput) {
    return this.auth.resetPassword(input)
  }

  @Post('change-password')
  @HttpCode(200)
  @Authenticated()
  @Sensitive()
  @ApiOperation({ summary: 'Trocar senha', description: 'Mantém a sessão atual e encerra as demais.' })
  @ApiOkResponse({ type: MessageDto })
  changePassword(@CurrentUser() user: AuthUser, @Body() input: ChangePasswordInput) {
    return this.auth.changePassword(user, input)
  }
}
