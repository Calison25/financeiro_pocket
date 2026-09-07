from uuid import UUID
from datetime import date
from typing import Literal

from fastapi import APIRouter, Depends, Query

from api.application.dtos.transaction_dto import (
    BulkDeleteResponse,
    BulkDuplicateResponse,
    BulkRealizedRequest,
    BulkRealizedResponse,
    SeriesUpdateResponse,
    TransactionCreate,
    TransactionIdsRequest,
    TransactionUpdate,
    TransactionResponse,
)
from api.application.dtos.transaction_summary_dto import TransactionSummaryResponse
from api.application.use_cases.transaction_use_cases import (
    ListTransactionsUseCase,
    CreateTransactionUseCase,
    UpdateTransactionUseCase,
    UpdateTransactionGroupUseCase,
    SetTransactionsRealizedUseCase,
    DuplicateTransactionUseCase,
    DuplicateTransactionsUseCase,
    DeleteTransactionUseCase,
    DeleteTransactionsUseCase,
    DeleteTransactionGroupUseCase,
)
from api.application.use_cases.transaction_summary_use_case import (
    GetTransactionSummaryUseCase,
)
from api.domain.entities.user import User
from api.infrastructure.http.auth import get_current_user
from api.infrastructure.http.dependencies import (
    get_list_transactions,
    get_create_transaction,
    get_update_transaction,
    get_update_transaction_group,
    get_set_transactions_realized,
    get_duplicate_transaction,
    get_duplicate_transactions,
    get_delete_transaction,
    get_delete_transactions,
    get_delete_transaction_group,
    get_transaction_summary,
)

router = APIRouter()


@router.get("", response_model=list[TransactionResponse])
async def list_transactions(
    current_user: User = Depends(get_current_user),
    card_id: UUID | None = Query(default=None),
    date_from: date | None = Query(default=None),
    date_to: date | None = Query(default=None),
    category_id: UUID | None = Query(default=None),
    is_scheduled: bool | None = Query(default=None),
    use_case: ListTransactionsUseCase = Depends(get_list_transactions),
):
    return await use_case.execute(
        card_id=card_id,
        household_id=current_user.household_id,
        date_from=date_from,
        date_to=date_to,
        category_id=category_id,
        is_scheduled=is_scheduled,
    )


@router.get("/summary", response_model=TransactionSummaryResponse)
async def get_summary(
    month: str = Query(..., pattern=r"^\d{4}-\d{2}$"),
    card_id: UUID | None = Query(default=None),
    current_user: User = Depends(get_current_user),
    use_case: GetTransactionSummaryUseCase = Depends(get_transaction_summary),
):
    return await use_case.execute(
        household_id=current_user.household_id,
        month=month,
        card_id=card_id,
    )


# As rotas /bulk/* vêm antes das paramétricas para não serem capturadas
# por /{transaction_id}.
@router.patch("/bulk/realized", response_model=BulkRealizedResponse)
async def set_transactions_realized(
    data: BulkRealizedRequest,
    current_user: User = Depends(get_current_user),
    use_case: SetTransactionsRealizedUseCase = Depends(get_set_transactions_realized),
):
    return await use_case.execute(
        data.ids, data.is_realized, current_user.household_id
    )


@router.post("/bulk/duplicate", response_model=BulkDuplicateResponse, status_code=201)
async def duplicate_transactions(
    data: TransactionIdsRequest,
    current_user: User = Depends(get_current_user),
    use_case: DuplicateTransactionsUseCase = Depends(get_duplicate_transactions),
):
    return await use_case.execute(data.ids, current_user.household_id)


@router.post("/bulk/delete", response_model=BulkDeleteResponse)
async def delete_transactions(
    data: TransactionIdsRequest,
    current_user: User = Depends(get_current_user),
    use_case: DeleteTransactionsUseCase = Depends(get_delete_transactions),
):
    return await use_case.execute(data.ids, current_user.household_id)


@router.post("", response_model=list[TransactionResponse], status_code=201)
async def create_transaction(
    data: TransactionCreate,
    current_user: User = Depends(get_current_user),
    use_case: CreateTransactionUseCase = Depends(get_create_transaction),
):
    return await use_case.execute(data, current_user.household_id)


@router.put("/{transaction_id}/group", response_model=SeriesUpdateResponse)
async def update_transaction_group(
    transaction_id: UUID,
    data: TransactionUpdate,
    scope: Literal["all", "future"] = Query(...),
    current_user: User = Depends(get_current_user),
    use_case: UpdateTransactionGroupUseCase = Depends(get_update_transaction_group),
):
    return await use_case.execute(transaction_id, data, current_user.household_id, scope)


@router.put("/{transaction_id}", response_model=TransactionResponse)
async def update_transaction(
    transaction_id: UUID,
    data: TransactionUpdate,
    current_user: User = Depends(get_current_user),
    use_case: UpdateTransactionUseCase = Depends(get_update_transaction),
):
    return await use_case.execute(transaction_id, data, current_user.household_id)


@router.delete("/{transaction_id}/group", status_code=204)
async def delete_transaction_group(
    transaction_id: UUID,
    scope: Literal["all", "future"] = Query(...),
    current_user: User = Depends(get_current_user),
    use_case: DeleteTransactionGroupUseCase = Depends(get_delete_transaction_group),
):
    await use_case.execute(transaction_id, current_user.household_id, scope)


@router.delete("/{transaction_id}", status_code=204)
async def delete_transaction(
    transaction_id: UUID,
    current_user: User = Depends(get_current_user),
    use_case: DeleteTransactionUseCase = Depends(get_delete_transaction),
):
    await use_case.execute(transaction_id, current_user.household_id)


@router.post(
    "/{transaction_id}/duplicate", response_model=TransactionResponse, status_code=201
)
async def duplicate_transaction(
    transaction_id: UUID,
    current_user: User = Depends(get_current_user),
    use_case: DuplicateTransactionUseCase = Depends(get_duplicate_transaction),
):
    return await use_case.execute(transaction_id, current_user.household_id)


