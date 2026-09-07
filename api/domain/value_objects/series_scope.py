from enum import StrEnum


class SeriesScope(StrEnum):
    """Abrangência de uma edição em uma série de transações."""

    ONE = "one"
    FUTURE = "future"
    ALL = "all"


class SeriesKind(StrEnum):
    """Tipo de série ao qual uma transação pertence."""

    INSTALLMENT = "installment"
    RECURRING = "recurring"
