import { Injectable, UnauthorizedException } from '@nestjs/common';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { ConfigService } from '@nestjs/config';
import { Request } from 'express';
import { ACCESS_TOKEN_COOKIE, readCookie } from '../../common/auth-cookies';
import { PrismaService } from '../../common/prisma/prisma.service';

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  constructor(
    private configService: ConfigService,
    private prismaService: PrismaService,
  ) {
    super({
      jwtFromRequest: (request: Request) =>
        readCookie(request, ACCESS_TOKEN_COOKIE) ||
        ExtractJwt.fromAuthHeaderAsBearerToken()(request),
      ignoreExpiration: false,
      secretOrKey: configService.getOrThrow<string>('JWT_SECRET'),
    });
  }

  async validate(payload: any) {
    if (typeof this.prismaService?.prisma?.user?.findUnique === 'function') {
      const user = await this.prismaService.prisma.user.findUnique({
        where: { id: payload.sub },
        select: { id: true, isActive: true, deletedAt: true },
      });
      if (!user || !user.isActive || user.deletedAt) {
        throw new UnauthorizedException('Account is inactive or suspended');
      }
    }

    return {
      id: payload.sub,
      email: payload.email,
      role: payload.role === 'PHARMACY' ? 'PHARMACY_OWNER' : payload.role,
      permissions: payload.permissions || [],
      pharmacyId: payload.pharmacyId || null,
      position: payload.position || null,
      firstLogin: payload.firstLogin || false,
    };
  }
}
