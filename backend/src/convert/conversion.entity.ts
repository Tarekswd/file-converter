import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  ManyToOne,
  CreateDateColumn,
} from 'typeorm';
import { User } from '../users/user.entity';

export type ConversionMode = 'free' | 'paid';

@Entity({ name: 'conversions' })
export class Conversion {
  @PrimaryGeneratedColumn()
  id!: number;  // <-- definite assignment

  @ManyToOne(() => User, (user) => user.conversions, {
    onDelete: 'SET NULL',
  })
  user!: User | null; // <-- definite assignment, nullable

  @Column()
  originalName!: string;

  @Column({ type: 'varchar', nullable: true })
  sourceMime!: string | null;


  @Column()
  targetFormat!: string;

  @Column({ type: 'varchar', default: 'free' })
  mode!: ConversionMode;

  @Column({ type: 'bigint', nullable: true })
  sizeBytes!: number | null;

  @Column({ type: 'int', nullable: true })
  durationMs!: number | null;

  @Column({ default: true })
  success!: boolean;

  @Column({ type: 'text', nullable: true })
  failureReason!: string | null;

  @CreateDateColumn()
  createdAt!: Date;
}
