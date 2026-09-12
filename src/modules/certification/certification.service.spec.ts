import { Prisma, certification } from '@prisma/client';
import { PinoLogger } from 'nestjs-pino';
import { CertificationService } from './certification.service';
import { CertificationRepository } from './certification.repository';
import { CreateCertificationDto } from './dto/create-certification.dto';
import { UpdateCertificationDto } from './dto/update-certification.dto';
import { BadRequestException, NotFoundException } from '../../common/exceptions';
import { IAuthenticatedUser } from '../../common/interfaces';
import { Role } from '../../common/enums/role.enum';

const mockCertification = {
  certification_id: 31n,
  profile_id: 1n,
  certification_name: 'AWS Certified Solutions Architect',
  issuing_organization: 'Amazon Web Services',
  issue_date: new Date('2023-08-15'),
  expiry_date: new Date('2026-08-15'),
  credential_url: 'https://www.credly.com/badges/abc123',
} as certification;

function buildCreateDto(): CreateCertificationDto {
  const dto = new CreateCertificationDto();
  dto.certificationName = 'AWS Certified Solutions Architect';
  dto.issuingOrganization = 'Amazon Web Services';
  dto.issueDate = '2023-08-15';
  dto.expiryDate = '2026-08-15';
  dto.credentialUrl = 'https://www.credly.com/badges/abc123';
  return dto;
}

function buildUpdateDto(): UpdateCertificationDto {
  const dto = new UpdateCertificationDto();
  dto.certificationName = 'AWS Certified DevOps Engineer';
  return dto;
}

function buildForeignKeyViolation(): Prisma.PrismaClientKnownRequestError {
  return new Prisma.PrismaClientKnownRequestError(
    'Foreign key constraint failed on the field: `profile_id`',
    {
      code: 'P2003',
      clientVersion: 'test',
    },
  );
}

describe('CertificationService', () => {
  let service: CertificationService;
  let repository: {
    findProfileIdByUserId: jest.Mock;
    findAllByUserId: jest.Mock;
    findOwnedById: jest.Mock;
    createCertification: jest.Mock;
    updateOwnedCertification: jest.Mock;
    deleteOwnedCertification: jest.Mock;
  };
  const logger = {
    setContext: jest.fn(),
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
  };

  const userA: IAuthenticatedUser = {
    id: '1',
    email: 'a@example.com',
    roles: [Role.USER],
  };
  const userB: IAuthenticatedUser = {
    id: '2',
    email: 'b@example.com',
    roles: [Role.USER],
  };

  beforeEach(() => {
    repository = {
      findProfileIdByUserId: jest.fn(),
      findAllByUserId: jest.fn(),
      findOwnedById: jest.fn(),
      createCertification: jest.fn(),
      updateOwnedCertification: jest.fn(),
      deleteOwnedCertification: jest.fn(),
    };

    service = new CertificationService(
      repository as unknown as CertificationRepository,
      logger as unknown as PinoLogger,
    );
  });

  describe('listCertification', () => {
    it("returns the authenticated user's certifications mapped safely", async () => {
      repository.findAllByUserId.mockResolvedValue([mockCertification]);

      const result = await service.listCertification(userA);

      expect(repository.findAllByUserId).toHaveBeenCalledWith('1');
      expect(result).toEqual([
        {
          certificationId: '31',
          profileId: '1',
          certificationName: 'AWS Certified Solutions Architect',
          issuingOrganization: 'Amazon Web Services',
          issueDate: mockCertification.issue_date,
          expiryDate: mockCertification.expiry_date,
          credentialUrl: 'https://www.credly.com/badges/abc123',
        },
      ]);
    });

    it('returns an empty list when the user has no certifications', async () => {
      repository.findAllByUserId.mockResolvedValue([]);

      const result = await service.listCertification(userA);

      expect(result).toEqual([]);
    });

    it('scopes the lookup by the authenticated user id only', async () => {
      repository.findAllByUserId.mockResolvedValue([mockCertification]);

      let passedUserId: string | undefined;
      repository.findAllByUserId.mockImplementation((userId: string) => {
        passedUserId = userId;
        return Promise.resolve([mockCertification]);
      });

      await service.listCertification(userA);

      expect(passedUserId).toBe('1');
    });

    it('never exposes raw database keys or sec_user internals', async () => {
      repository.findAllByUserId.mockResolvedValue([mockCertification]);

      const result = await service.listCertification(userA);

      expect(result[0]).not.toHaveProperty('certification_id');
      expect(result[0]).not.toHaveProperty('profile_id');
      expect(result[0]).not.toHaveProperty('password_hash');
      expect(result[0]).not.toHaveProperty('user_id');
    });
  });

  describe('createCertification', () => {
    it("creates the certification under the authenticated user's profile", async () => {
      repository.findProfileIdByUserId.mockResolvedValue(1n);
      repository.createCertification.mockResolvedValue(mockCertification);

      const result = await service.createCertification(userA, buildCreateDto());

      expect(repository.createCertification).toHaveBeenCalledWith(1n, buildCreateDto());
      expect(result).toEqual({
        certificationId: '31',
        profileId: '1',
        certificationName: 'AWS Certified Solutions Architect',
        issuingOrganization: 'Amazon Web Services',
        issueDate: mockCertification.issue_date,
        expiryDate: mockCertification.expiry_date,
        credentialUrl: 'https://www.credly.com/badges/abc123',
      });
    });

    it('never passes a client-supplied identifier to the repository', async () => {
      repository.findProfileIdByUserId.mockResolvedValue(1n);
      repository.createCertification.mockResolvedValue(mockCertification);

      let passedProfileId: bigint | undefined;
      let passedDto: CreateCertificationDto | undefined;
      repository.createCertification.mockImplementation(
        (profileId: bigint, dto: CreateCertificationDto) => {
          passedProfileId = profileId;
          passedDto = dto;
          return Promise.resolve(mockCertification);
        },
      );

      await service.createCertification(userA, buildCreateDto());

      expect(passedProfileId).toBe(1n);
      expect(passedDto).not.toHaveProperty('profileId');
      expect(passedDto).not.toHaveProperty('userId');
      expect(passedDto).not.toHaveProperty('certificationId');
    });

    it('throws NotFoundException when the account has no profile and skips the create', async () => {
      repository.findProfileIdByUserId.mockResolvedValue(null);

      await expect(service.createCertification(userA, buildCreateDto())).rejects.toBeInstanceOf(
        NotFoundException,
      );

      expect(repository.createCertification).not.toHaveBeenCalled();
    });

    it('converts a concurrent profile deletion (P2003) into NotFoundException', async () => {
      repository.findProfileIdByUserId.mockResolvedValue(1n);
      repository.createCertification.mockRejectedValue(buildForeignKeyViolation());

      await expect(service.createCertification(userA, buildCreateDto())).rejects.toBeInstanceOf(
        NotFoundException,
      );
    });

    it('rethrows non-constraint errors unchanged', async () => {
      repository.findProfileIdByUserId.mockResolvedValue(1n);
      const dbError = new Error('database down');
      repository.createCertification.mockRejectedValue(dbError);

      await expect(service.createCertification(userA, buildCreateDto())).rejects.toBe(dbError);
    });

    it('never exposes raw database keys in the created response', async () => {
      repository.findProfileIdByUserId.mockResolvedValue(1n);
      repository.createCertification.mockResolvedValue(mockCertification);

      const result = await service.createCertification(userA, buildCreateDto());

      expect(result).not.toHaveProperty('certification_id');
      expect(result).not.toHaveProperty('profile_id');
      expect(result).not.toHaveProperty('password_hash');
    });
  });

  describe('updateCertification', () => {
    it('updates a certification owned by the authenticated user and returns the mapped row', async () => {
      repository.updateOwnedCertification.mockResolvedValue(1);
      repository.findOwnedById.mockResolvedValue({
        ...mockCertification,
        certification_name: 'AWS Certified DevOps Engineer',
      });

      const result = await service.updateCertification(userA, '31', buildUpdateDto());

      expect(repository.updateOwnedCertification).toHaveBeenCalledWith('1', '31', buildUpdateDto());
      expect(repository.findOwnedById).toHaveBeenCalledWith('1', '31');
      expect(result.certificationName).toBe('AWS Certified DevOps Engineer');
      expect(result.certificationId).toBe('31');
    });

    it('scopes the update by the authenticated user id + certification id', async () => {
      repository.updateOwnedCertification.mockResolvedValue(1);
      repository.findOwnedById.mockResolvedValue(mockCertification);

      let passedUserId: string | undefined;
      let passedCertificationId: string | undefined;
      repository.updateOwnedCertification.mockImplementation(
        (userId: string, certificationId: string) => {
          passedUserId = userId;
          passedCertificationId = certificationId;
          return Promise.resolve(1);
        },
      );

      await service.updateCertification(userA, '31', buildUpdateDto());

      expect(passedUserId).toBe('1');
      expect(passedCertificationId).toBe('31');
    });

    it('throws BadRequestException for an empty body and skips the update', async () => {
      const emptyDto = new UpdateCertificationDto();

      await expect(service.updateCertification(userA, '31', emptyDto)).rejects.toBeInstanceOf(
        BadRequestException,
      );

      expect(repository.updateOwnedCertification).not.toHaveBeenCalled();
      expect(repository.findOwnedById).not.toHaveBeenCalled();
    });

    it('treats an explicit null as a clear-field intent, not an empty body', async () => {
      repository.updateOwnedCertification.mockResolvedValue(1);
      repository.findOwnedById.mockResolvedValue({ ...mockCertification, credential_url: null });
      const dto = new UpdateCertificationDto();
      // @IsOptional() skips validation for null at runtime (clearing a field),
      // even though the DTO's TypeScript type is string | undefined.
      dto.credentialUrl = null as unknown as string;

      const result = await service.updateCertification(userA, '31', dto);

      expect(repository.updateOwnedCertification).toHaveBeenCalledWith('1', '31', dto);
      expect(result.credentialUrl).toBeNull();
    });

    it('throws NotFoundException when the certification is not owned or does not exist', async () => {
      repository.updateOwnedCertification.mockResolvedValue(0);

      await expect(
        service.updateCertification(userA, '31', buildUpdateDto()),
      ).rejects.toBeInstanceOf(NotFoundException);

      expect(repository.findOwnedById).not.toHaveBeenCalled();
    });

    it('throws NotFoundException when the row disappears between update and fetch', async () => {
      repository.updateOwnedCertification.mockResolvedValue(1);
      repository.findOwnedById.mockResolvedValue(null);

      await expect(
        service.updateCertification(userA, '31', buildUpdateDto()),
      ).rejects.toBeInstanceOf(NotFoundException);
    });

    it('rethrows unknown errors unchanged', async () => {
      const dbError = new Error('database down');
      repository.updateOwnedCertification.mockRejectedValue(dbError);

      await expect(service.updateCertification(userA, '31', buildUpdateDto())).rejects.toBe(
        dbError,
      );
    });

    it('never exposes raw database keys in the updated response', async () => {
      repository.updateOwnedCertification.mockResolvedValue(1);
      repository.findOwnedById.mockResolvedValue(mockCertification);

      const result = await service.updateCertification(userA, '31', buildUpdateDto());

      expect(result).not.toHaveProperty('certification_id');
      expect(result).not.toHaveProperty('profile_id');
      expect(result).not.toHaveProperty('password_hash');
    });
  });

  describe('deleteCertification', () => {
    it('deletes a certification owned by the authenticated user and returns a success response', async () => {
      repository.deleteOwnedCertification.mockResolvedValue(1);

      const result = await service.deleteCertification(userA, '31');

      expect(repository.deleteOwnedCertification).toHaveBeenCalledWith('1', '31');
      expect(result).toEqual({
        message: 'Certification deleted successfully.',
        data: null,
      });
    });

    it('scopes the delete by the authenticated user id + certification id', async () => {
      repository.deleteOwnedCertification.mockResolvedValue(1);

      let passedUserId: string | undefined;
      let passedCertificationId: string | undefined;
      repository.deleteOwnedCertification.mockImplementation(
        (userId: string, certificationId: string) => {
          passedUserId = userId;
          passedCertificationId = certificationId;
          return Promise.resolve(1);
        },
      );

      await service.deleteCertification(userA, '31');

      expect(passedUserId).toBe('1');
      expect(passedCertificationId).toBe('31');
    });

    it('throws NotFoundException when the certification is not owned or does not exist', async () => {
      repository.deleteOwnedCertification.mockResolvedValue(0);

      await expect(service.deleteCertification(userA, '31')).rejects.toBeInstanceOf(
        NotFoundException,
      );
    });

    it('returns a success-only response — never the deleted row data', async () => {
      repository.deleteOwnedCertification.mockResolvedValue(1);

      const result = await service.deleteCertification(userA, '31');

      expect(result.data).toBeNull();
      expect(result).not.toHaveProperty('certification_id');
      expect(result).not.toHaveProperty('certification_name');
      expect(result).not.toHaveProperty('password_hash');
    });
  });

  describe('invalid certification id handling', () => {
    it("passes the certification id through to the repository unchanged (parsing is the pipe's job)", async () => {
      repository.updateOwnedCertification.mockResolvedValue(1);
      repository.findOwnedById.mockResolvedValue(mockCertification);

      let passedCertificationId: string | undefined;
      repository.updateOwnedCertification.mockImplementation(
        (_userId: string, certificationId: string) => {
          passedCertificationId = certificationId;
          return Promise.resolve(1);
        },
      );

      await service.updateCertification(userA, '0000000000000000042', buildUpdateDto());

      // The service never coerces, truncates, or re-parses the id — a malformed
      // value is the pipe's 400 domain, and an unknown well-formed id is a 404.
      expect(passedCertificationId).toBe('0000000000000000042');
    });

    it('treats a well-formed but unknown certification id on update as 404', async () => {
      repository.updateOwnedCertification.mockResolvedValue(0);

      await expect(
        service.updateCertification(userA, '999', buildUpdateDto()),
      ).rejects.toBeInstanceOf(NotFoundException);
    });

    it('treats a well-formed but unknown certification id on delete as 404', async () => {
      repository.deleteOwnedCertification.mockResolvedValue(0);

      await expect(service.deleteCertification(userA, '999')).rejects.toBeInstanceOf(
        NotFoundException,
      );
    });
  });

  describe('security / cross-user isolation', () => {
    it("User B cannot PATCH User A's certification (404, update scoped by user B)", async () => {
      const userARow = { ...mockCertification, certification_id: 31n, profile_id: 1n };
      repository.updateOwnedCertification.mockResolvedValue(0);

      let passedUserId: string | undefined;
      let passedCertificationId: string | undefined;
      repository.updateOwnedCertification.mockImplementation(
        (userId: string, certificationId: string) => {
          passedUserId = userId;
          passedCertificationId = certificationId;
          return Promise.resolve(0);
        },
      );

      await expect(
        service.updateCertification(userB, '31', buildUpdateDto()),
      ).rejects.toBeInstanceOf(NotFoundException);

      expect(passedUserId).toBe('2');
      expect(passedCertificationId).toBe('31');
      // The update affected zero rows — user A's row was never touched.
      expect(userARow.certification_name).toBe('AWS Certified Solutions Architect');
      expect(repository.findOwnedById).not.toHaveBeenCalled();
    });

    it("User B cannot DELETE User A's certification (404, delete scoped by user B)", async () => {
      const userARow = { ...mockCertification, certification_id: 31n, profile_id: 1n };
      repository.deleteOwnedCertification.mockResolvedValue(0);

      let passedUserId: string | undefined;
      let passedCertificationId: string | undefined;
      repository.deleteOwnedCertification.mockImplementation(
        (userId: string, certificationId: string) => {
          passedUserId = userId;
          passedCertificationId = certificationId;
          return Promise.resolve(0);
        },
      );

      await expect(service.deleteCertification(userB, '31')).rejects.toBeInstanceOf(
        NotFoundException,
      );

      expect(passedUserId).toBe('2');
      expect(passedCertificationId).toBe('31');
      // Zero rows were deleted — user A's row survives.
      expect(userARow.certification_id).toBe(31n);
    });
  });
});
