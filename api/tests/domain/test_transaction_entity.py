"""Testes unitários da entidade Transaction: duplicação e realização."""
from datetime import date, datetime, timezone
from decimal import Decimal
from uuid import uuid4

from api.domain.entities.transaction import (
    Transaction,
    has_installment_suffix,
    strip_installment_suffix,
)
from api.domain.value_objects.transaction_type import TransactionType

_NOW = datetime(2025, 5, 10, 12, 0, 0, tzinfo=timezone.utc)


def _make_transaction(**kwargs) -> Transaction:
    defaults = dict(
        id=uuid4(),
        card_id=uuid4(),
        description="Compra qualquer",
        amount=Decimal("100.00"),
        type=TransactionType.EXPENSE,
        category_id=uuid4(),
        date=date(2025, 3, 15),
        transaction_date=date(2025, 3, 10),
        created_at=datetime(2025, 3, 15, 10, 0, 0, tzinfo=timezone.utc),
    )
    defaults.update(kwargs)
    return Transaction(**defaults)


# ---------------------------------------------------------------------------
# duplicate_as_pending
# ---------------------------------------------------------------------------


def test_copia_de_realizada_nasce_pendente():
    original = _make_transaction(is_realized=True)

    copy = original.duplicate_as_pending(new_id=uuid4(), created_at=_NOW)

    assert copy.is_realized is False


def test_copia_zera_vinculos_de_serie():
    original = _make_transaction(
        is_recurring=True,
        recurring_transaction_id=uuid4(),
        installment_group_id=uuid4(),
    )

    copy = original.duplicate_as_pending(new_id=uuid4(), created_at=_NOW)

    assert copy.is_recurring is False
    assert copy.recurring_transaction_id is None
    assert copy.installment_group_id is None


def test_copia_remove_sufixo_de_parcela_da_descricao():
    com_sufixo = _make_transaction(description="Notebook (3/8)")
    sem_sufixo = _make_transaction(description="Notebook")
    fracao_no_meio = _make_transaction(description="Plano 5/5 anos")

    assert (
        com_sufixo.duplicate_as_pending(new_id=uuid4(), created_at=_NOW).description
        == "Notebook"
    )
    assert (
        sem_sufixo.duplicate_as_pending(new_id=uuid4(), created_at=_NOW).description
        == "Notebook"
    )
    assert (
        fracao_no_meio.duplicate_as_pending(
            new_id=uuid4(), created_at=_NOW
        ).description
        == "Plano 5/5 anos"
    )


def test_copia_preserva_campos_e_troca_identidade():
    original = _make_transaction(
        amount=Decimal("249.90"),
        type=TransactionType.INCOME,
        date=date(2025, 7, 20),
        transaction_date=date(2025, 7, 3),
        is_scheduled=True,
        scheduled_date=date(2025, 7, 20),
        is_bill=True,
        notes="anotação",
    )
    new_id = uuid4()

    copy = original.duplicate_as_pending(new_id=new_id, created_at=_NOW)

    assert copy.card_id == original.card_id
    assert copy.amount == original.amount
    assert copy.type == original.type
    assert copy.category_id == original.category_id
    assert copy.date == original.date
    assert copy.transaction_date == original.transaction_date
    assert copy.is_scheduled == original.is_scheduled
    assert copy.scheduled_date == original.scheduled_date
    assert copy.is_bill == original.is_bill
    assert copy.notes == original.notes
    assert copy.id == new_id
    assert copy.id != original.id
    assert copy.created_at == _NOW
    assert copy.created_at != original.created_at


def test_copia_sem_data_real_usa_dia_um_da_competencia():
    original = _make_transaction(date=date(2025, 9, 23), transaction_date=None)

    copy = original.duplicate_as_pending(new_id=uuid4(), created_at=_NOW)

    assert copy.transaction_date == date(2025, 9, 1)


# ---------------------------------------------------------------------------
# with_realized
# ---------------------------------------------------------------------------


def test_with_realized_altera_somente_is_realized():
    original = _make_transaction(
        is_scheduled=True,
        scheduled_date=date(2025, 3, 15),
        is_realized=True,
        is_recurring=True,
    )

    updated = original.with_realized(False)

    assert updated.is_realized is False
    assert updated.is_scheduled is True
    assert updated.scheduled_date == date(2025, 3, 15)
    assert updated.is_recurring is True
    assert updated.id == original.id


# ---------------------------------------------------------------------------
# Helpers de sufixo de parcela
# ---------------------------------------------------------------------------


def test_helpers_de_sufixo_de_parcela():
    assert has_installment_suffix("Notebook (3/8)") is True
    assert has_installment_suffix("Notebook") is False
    assert has_installment_suffix("Plano 5/5 anos") is False
    assert strip_installment_suffix("Notebook (3/8)") == "Notebook"
    assert strip_installment_suffix("Notebook") == "Notebook"
    assert strip_installment_suffix("Plano 5/5 anos") == "Plano 5/5 anos"
