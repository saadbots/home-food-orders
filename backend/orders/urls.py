
from django.urls import path

from .views import (
    OrderListView,
    OrderDetailView,
    update_order_status,
)

urlpatterns = [
    path("chef/orders/", OrderListView.as_view(), name="order-list"),
    path("chef/orders/<int:pk>/", OrderDetailView.as_view(), name="order-detail"),
    path(
        "chef/orders/<int:pk>/status/",
        update_order_status,
        name="update-order-status",
    ),
]
