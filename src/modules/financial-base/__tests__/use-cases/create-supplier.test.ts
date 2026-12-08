import { SupplierNifAlreadyExistsError } from "../../domain/errors.js";
import { FakeCostCenterCategoryRepository } from "../fakes/fake-cost-center-category-repository.js";
import { FakeLocationRead } from "../fakes/fake-location-read.js";
import { mintOrganizationId } from "../../../../kernel/organization-id.js";
import { CreateSupplierUseCase } from "../../application/use-cases/create-supplier.use-case.js";
import { FakeSupplierRepository } from "../fakes/fake-supplier-repository.js";

const ORG_ID = mintOrganizationId("org-test");

describe("CreateSupplierUseCase", () => {
  let repo: FakeSupplierRepository;
  let useCase: CreateSupplierUseCase;

  beforeEach(() => {
    repo = new FakeSupplierRepository();
    useCase = new CreateSupplierUseCase(repo, new FakeCostCenterCategoryRepository(), new FakeLocationRead());
  });

  it("cria um fornecedor e persiste-o", async () => {
    const result = await useCase.execute({ organizationId: ORG_ID, name: "Aldeia Portugal" });

    expect(result.id).toBeDefined();
    expect(result.name).toBe("Aldeia Portugal");
    expect(result.status).toBe("active");

    const saved = await repo.findById(ORG_ID, result.id);
    expect(saved).not.toBeNull();
  });

  it("cria um fornecedor com campos opcionais", async () => {
    const result = await useCase.execute({
      organizationId: ORG_ID,
      name: "Makro",
      nif: "500123456",
      email: "encomendas@makro.pt",
      paymentTermsDays: 30,
    });

    expect(result.nif).toBe("500123456");
    expect(result.email).toBe("encomendas@makro.pt");
    expect(result.paymentTermsDays).toBe(30);
    expect(result.iban).toBeNull();
  });

  it("guarda o NIF normalizado (sem espaços, pontos nem hífens)", async () => {
    const result = await useCase.execute({ organizationId: ORG_ID, name: "Makro", nif: " 500.123-456 " });
    expect(result.nif).toBe("500123456");
  });

  it("um NIF = um fornecedor: recusa um segundo fornecedor com o mesmo NIF", async () => {
    const first = await useCase.execute({ organizationId: ORG_ID, name: "Makro", nif: "500123456" });
    const err = await useCase.execute({ organizationId: ORG_ID, name: "Makro Portugal", nif: "500 123 456" }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(SupplierNifAlreadyExistsError);
    expect((err as SupplierNifAlreadyExistsError).existingSupplierId).toBe(first.id);
  });

  it("fornecedores sem NIF não colidem entre si", async () => {
    await useCase.execute({ organizationId: ORG_ID, name: "Feira", nif: null });
    await expect(useCase.execute({ organizationId: ORG_ID, name: "Mercado", nif: "" })).resolves.toBeDefined();
  });
});
