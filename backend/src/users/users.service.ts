import { ConflictException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { User } from './user.entity';

type CreateUserInput = {
  email: string;
  name?: string;
  passwordHash: string;
};

type PostgresError = {
  code?: string;
};

@Injectable()
export class UsersService {
  constructor(
    @InjectRepository(User)
    private readonly usersRepository: Repository<User>,
  ) {}

  async create(input: CreateUserInput): Promise<User> {
    const user = this.usersRepository.create({
      email: input.email.toLowerCase(),
      name: input.name ?? null,
      passwordHash: input.passwordHash,
    });

    try {
      return await this.usersRepository.save(user);
    } catch (error: unknown) {
      const postgresError = error as PostgresError;
      if (postgresError.code === '23505') {
        throw new ConflictException('Email is already registered');
      }

      throw error;
    }
  }

  findByEmail(email: string): Promise<User | null> {
    return this.usersRepository.findOne({
      where: { email: email.toLowerCase() },
    });
  }

  findById(id: string): Promise<User | null> {
    return this.usersRepository.findOne({ where: { id } });
  }
}
