UPDATE recovery SET next_send=$2 WHERE mailbox=$1 AND next_send <= $3;
