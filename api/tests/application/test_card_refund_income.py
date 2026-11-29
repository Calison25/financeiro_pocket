"""Caracterização: estorno = transação INCOME num cartão de crédito.
O backend não valida o tipo pela origem; estes testes congelam o comportamento."""
import asyncio
from datetime import date
from decimal import Decimal

from api.application.dtos.transaction_dto import TransactionUpdate
from api.application.use_cases.transaction_use_cases import (
    CreateTransactionUseCase,
    UpdateTransactionUseCase,
)
from api.domain.value_objects.transaction_type import TransactionType
from api.tests.application.subcategory_fakes import FakeSubcategoryRepo
from api.tests.application.test_transaction_category_reuse import (
    _HOUSEHOLD_ID,
    FakeCardRepo,
    FakeCategoryRepo,
    FakeTransactionRepo,
    _create_data,
    _existing_transaction,
)


def _create_use_case() -> CreateTransactionUseCase:
    return CreateTransactionUseCase(
        transaction_repo=FakeTransactionRepo(),
        category_repo=FakeCategoryRepo(),
        card_repo=FakeCardRepo(),
        subcategory_repo=FakeSubcategoryRepo(),
    )


def _create(**kwargs):
    data = _create_data(type=TransactionType.INCOME, **kwargs)
    return asyncio.run(_create_use_case().execute(data, _HOUSEHOLD_ID))


def test_income_unico_em_cartao_e_aceito_e_realizado():
    created = _create(is_scheduled=False)

    assert len(created) == 1
    assert created[0].type == TransactionType.INCOME
    assert created[0].is_realized is True


def test_income_parcelado_em_3x_gera_tres_ocorrencias_income():
    created = _create(installments=3, description="Estorno")

    assert [t.description for t in created] == [
        "Estorno (1/3)",
        "Estorno (2/3)",
        "Estorno (3/3)",
    ]
    assert all(t.type == TransactionType.INCOME for t in created)


def test_income_agendado_fica_pendente_com_data_agendada():
    created = _create(is_scheduled=True)

    assert created[0].type == TransactionType.INCOME
    assert created[0].is_realized is False
    assert created[0].scheduled_date == date(2026, 9, 15)


def test_update_de_expense_para_income_no_cartao_persiste():
    tx = _existing_transaction(type=TransactionType.EXPENSE, amount=Decimal("50.00"))
    repo = FakeTransactionRepo(transaction=tx)
    use_case = UpdateTransactionUseCase(
        repo=repo,
        card_repo=FakeCardRepo(),
        category_repo=FakeCategoryRepo(),
        subcategory_repo=FakeSubcategoryRepo(),
    )

    updated = asyncio.run(
        use_case.execute(
            tx.id, TransactionUpdate(type=TransactionType.INCOME), _HOUSEHOLD_ID
        )
    )

    assert updated.type == TransactionType.INCOME
    assert repo.updated is not None
    assert repo.updated.type == TransactionType.INCOME
    assert repo.updated.card_id == tx.card_id
