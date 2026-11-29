import calendar
import re
from datetime import date, datetime
from decimal import Decimal
from uuid import UUID

from pydantic import BaseModel, ConfigDict

from api.domain.value_objects.series_scope import SeriesKind
from api.domain.value_objects.transaction_type import TransactionType

# Sufixo de parcela no fim da descrição, ex.: "Notebook (3/8)".
INSTALLMENT_SUFFIX_RE = re.compile(r"\s*\(\d+/\d+\)$")


def has_installment_suffix(description: str) -> bool:
    """Indica se a descrição termina com o sufixo de parcela "(n/m)"."""
    return INSTALLMENT_SUFFIX_RE.search(description) is not None


def strip_installment_suffix(description: str) -> str:
    """Remove o sufixo de parcela "(n/m)" do fim da descrição, se houver."""
    return INSTALLMENT_SUFFIX_RE.sub("", description)


class Transaction(BaseModel):
    id: UUID
    card_id: UUID
    description: str
    amount: Decimal
    type: TransactionType
    category_id: UUID | None = None
    subcategory_id: UUID | None = None
    date: date
    transaction_date: date | None = None
    is_scheduled: bool = False
    scheduled_date: date | None = None
    is_realized: bool = False
    is_recurring: bool = False
    is_bill: bool = False
    recurring_transaction_id: UUID | None = None
    installment_group_id: UUID | None = None
    notes: str | None = None
    created_at: datetime

    def duplicate_as_pending(self, new_id: UUID, created_at: datetime) -> "Transaction":
        """Cria uma cópia independente e pendente desta transação.

        A cópia nunca herda o vínculo com a série de origem (recorrência ou
        parcelamento) nem o status de realizada: é uma transação nova que o
        usuário ainda vai confirmar.
        """
        return self.model_copy(
            update={
                "id": new_id,
                "description": strip_installment_suffix(self.description),
                "transaction_date": self.transaction_date or self.date.replace(day=1),
                "is_realized": False,
                "is_recurring": False,
                "recurring_transaction_id": None,
                "installment_group_id": None,
                "created_at": created_at,
            }
        )

    def with_realized(self, is_realized: bool) -> "Transaction":
        """Cópia com apenas o status de realização alterado."""
        return self.model_copy(update={"is_realized": is_realized})


def installment_suffix_of(description: str) -> str:
    """Extrai o sufixo de parcela "(n/m)" (com o espaço original) do fim da descrição.

    Retorna string vazia quando a descrição não termina com o sufixo.
    """
    match = INSTALLMENT_SUFFIX_RE.search(description)
    return match.group(0) if match else ""


def competence_start(d: date) -> date:
    """Primeiro dia do mês de competência de `d`."""
    return d.replace(day=1)


def apply_day(competence: date, day: int) -> date:
    """Aplica `day` ao mês/ano de `competence`, com clamp para o último dia do mês."""
    last_day = calendar.monthrange(competence.year, competence.month)[1]
    return competence.replace(day=min(day, last_day))


class SeriesRef(BaseModel):
    """Referência à série (parcelamento ou recorrência) de uma transação."""

    model_config = ConfigDict(frozen=True)

    kind: SeriesKind
    group_id: UUID


def series_ref_of(tx: "Transaction") -> SeriesRef | None:
    """Identifica a série à qual a transação pertence, se houver.

    Parcelamento tem prioridade sobre recorrência quando ambos os vínculos
    estiverem presentes.
    """
    if tx.installment_group_id is not None:
        return SeriesRef(kind=SeriesKind.INSTALLMENT, group_id=tx.installment_group_id)
    if tx.recurring_transaction_id is not None:
        return SeriesRef(kind=SeriesKind.RECURRING, group_id=tx.recurring_transaction_id)
    return None


class SeriesFields(BaseModel):
    """Campos que se propagam para as demais ocorrências de uma série.

    `card_id` ausente (None) mantém o meio de pagamento de cada ocorrência.
    """

    card_id: UUID | None = None
    description: str
    amount: Decimal
    type: TransactionType
    category_id: UUID | None
    subcategory_id: UUID | None = None
    notes: str | None
    is_bill: bool
    transaction_date: date


def apply_series_fields(
    tx: "Transaction", fields: SeriesFields, kind: SeriesKind
) -> "Transaction":
    """Aplica os campos propagáveis de `fields` a uma ocorrência da série.

    A descrição base recebe de volta o sufixo de parcela da ocorrência (se
    houver). A data efetiva é a exata do formulário para parcelamentos, e
    para recorrências é o dia informado aplicado à competência da própria
    ocorrência (com clamp para o último dia do mês).
    """
    transaction_date = (
        fields.transaction_date
        if kind is SeriesKind.INSTALLMENT
        else apply_day(tx.date, fields.transaction_date.day)
    )
    return tx.model_copy(
        update={
            "card_id": fields.card_id or tx.card_id,
            "description": fields.description + installment_suffix_of(tx.description),
            "amount": fields.amount,
            "type": fields.type,
            "category_id": fields.category_id,
            "subcategory_id": fields.subcategory_id,
            "notes": fields.notes,
            "is_bill": fields.is_bill,
            "transaction_date": transaction_date,
        }
    )
