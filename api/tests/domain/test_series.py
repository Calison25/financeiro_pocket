"""Testes unitários do conceito de série e da regra de propagação."""
from datetime import date, datetime, timezone
from decimal import Decimal
from uuid import uuid4

from api.domain.entities.transaction import (
    SeriesFields,
    SeriesRef,
    Transaction,
    apply_day,
    apply_series_fields,
    competence_start,
    installment_suffix_of,
    series_ref_of,
)
from api.domain.value_objects.series_scope import SeriesKind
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
# series_ref_of
# ---------------------------------------------------------------------------


def test_series_ref_of_com_installment_group_id_retorna_kind_installment():
    group_id = uuid4()
    tx = _make_transaction(installment_group_id=group_id)

    ref = series_ref_of(tx)

    assert ref == SeriesRef(kind=SeriesKind.INSTALLMENT, group_id=group_id)


def test_series_ref_of_com_recurring_transaction_id_retorna_kind_recurring():
    recurring_id = uuid4()
    tx = _make_transaction(recurring_transaction_id=recurring_id)

    ref = series_ref_of(tx)

    assert ref == SeriesRef(kind=SeriesKind.RECURRING, group_id=recurring_id)


def test_series_ref_of_com_ambos_prioriza_installment():
    group_id = uuid4()
    tx = _make_transaction(
        installment_group_id=group_id, recurring_transaction_id=uuid4()
    )

    ref = series_ref_of(tx)

    assert ref == SeriesRef(kind=SeriesKind.INSTALLMENT, group_id=group_id)


def test_series_ref_of_sem_vinculo_retorna_none_mesmo_com_sufixo_na_descricao():
    tx = _make_transaction(description="Compra (2/10)")

    assert series_ref_of(tx) is None


# ---------------------------------------------------------------------------
# competence_start
# ---------------------------------------------------------------------------


def test_competence_start_retorna_primeiro_dia_do_mes():
    assert competence_start(date(2025, 6, 17)) == date(2025, 6, 1)


# ---------------------------------------------------------------------------
# apply_day
# ---------------------------------------------------------------------------


def test_apply_day_com_clamp_em_mes_curto():
    assert apply_day(date(2025, 2, 10), 31) == date(2025, 2, 28)


def test_apply_day_com_clamp_em_ano_bissexto():
    assert apply_day(date(2024, 2, 10), 31) == date(2024, 2, 29)


# ---------------------------------------------------------------------------
# apply_series_fields
# ---------------------------------------------------------------------------


def _make_fields(**kwargs) -> SeriesFields:
    defaults = dict(
        description="Novo",
        amount=Decimal("150.00"),
        type=TransactionType.EXPENSE,
        category_id=uuid4(),
        notes="nota nova",
        is_bill=True,
        transaction_date=date(2025, 6, 5),
    )
    defaults.update(kwargs)
    return SeriesFields(**defaults)


def test_apply_series_fields_preserva_campos_de_identidade_e_estado():
    original = _make_transaction(
        date=date(2025, 6, 15),
        is_realized=True,
        is_scheduled=True,
        scheduled_date=date(2025, 6, 15),
        is_recurring=True,
        recurring_transaction_id=uuid4(),
        installment_group_id=None,
        created_at=_NOW,
    )
    fields = _make_fields()

    updated = apply_series_fields(original, fields, SeriesKind.RECURRING)

    assert updated.id == original.id
    assert updated.card_id == original.card_id
    assert updated.date == original.date
    assert updated.is_realized == original.is_realized
    assert updated.is_scheduled == original.is_scheduled
    assert updated.scheduled_date == original.scheduled_date
    assert updated.is_recurring == original.is_recurring
    assert updated.recurring_transaction_id == original.recurring_transaction_id
    assert updated.installment_group_id == original.installment_group_id
    assert updated.created_at == original.created_at


def test_apply_series_fields_propaga_subcategory_id():
    original = _make_transaction(subcategory_id=uuid4(), created_at=_NOW)
    new_subcategory_id = uuid4()
    fields = _make_fields(subcategory_id=new_subcategory_id)

    updated = apply_series_fields(original, fields, SeriesKind.RECURRING)

    assert updated.subcategory_id == new_subcategory_id


def test_apply_series_fields_em_parcela_preserva_sufixo_da_ocorrencia():
    original = _make_transaction(description="Antigo (3/8)")
    fields = _make_fields(description="Novo")

    updated = apply_series_fields(original, fields, SeriesKind.INSTALLMENT)

    assert updated.description == "Novo (3/8)"


def test_apply_series_fields_em_recorrente_sem_sufixo_usa_descricao_pura():
    original = _make_transaction(description="Antiga")
    fields = _make_fields(description="Nova")

    updated = apply_series_fields(original, fields, SeriesKind.RECURRING)

    assert updated.description == "Nova"


def test_apply_series_fields_recurring_aplica_dia_na_competencia_da_ocorrencia_com_clamp():
    original = _make_transaction(date=date(2025, 2, 15))
    fields = _make_fields(transaction_date=date(2025, 1, 31))

    updated = apply_series_fields(original, fields, SeriesKind.RECURRING)

    assert updated.transaction_date == date(2025, 2, 28)


def test_apply_series_fields_installment_usa_data_exata_do_fields():
    original = _make_transaction(date=date(2025, 2, 15))
    fields = _make_fields(transaction_date=date(2025, 6, 20))

    updated = apply_series_fields(original, fields, SeriesKind.INSTALLMENT)

    assert updated.transaction_date == date(2025, 6, 20)


# ---------------------------------------------------------------------------
# installment_suffix_of
# ---------------------------------------------------------------------------


def test_installment_suffix_of_extrai_sufixo():
    assert installment_suffix_of("Notebook (3/8)") == " (3/8)"


def test_installment_suffix_of_sem_sufixo_retorna_vazio():
    assert installment_suffix_of("Notebook") == ""
