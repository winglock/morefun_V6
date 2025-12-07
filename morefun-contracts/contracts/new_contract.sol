// SPDX-License-Identifier: MIT
pragma solidity ^ 0.8.20;

import "@openzeppelin/contracts/security/ReentrancyGuard.sol";
import "@openzeppelin/contracts/security/Pausable.sol";
import "@openzeppelin/contracts/access/Ownable.sol";

contract SimpleVault is ReentrancyGuard, Pausable, Ownable {

    mapping(address => uint256) public balances;
    uint256 public totalDeposits;
    
    event Deposit(address indexed user, uint256 amount);
    event Withdraw(address indexed user, uint256 amount);
    event Transfer(address indexed from, address indexed to, uint256 amount);

    constructor() { }

    function deposit() external payable nonReentrant whenNotPaused {
        require(msg.value > 0, "Amount must be > 0");
        balances[msg.sender] += msg.value;
        totalDeposits += msg.value;
        emit Deposit(msg.sender, msg.value);
    }

    function withdraw(uint256 amount) external nonReentrant whenNotPaused {
        require(amount > 0, "Amount must be > 0");
        require(balances[msg.sender] >= amount, "Insufficient balance");
        balances[msg.sender] -= amount;
        totalDeposits -= amount;
        (bool success, ) = payable(msg.sender).call{ value: amount } ("");
        require(success, "Transfer failed");
        emit Withdraw(msg.sender, amount);
    }

    function transfer(address to, uint256 amount) external nonReentrant whenNotPaused {
        require(to != address(0), "Invalid address");
        require(amount > 0, "Amount must be > 0");
        require(balances[msg.sender] >= amount, "Insufficient balance");
        balances[msg.sender] -= amount;
        balances[to] += amount;
        emit Transfer(msg.sender, to, amount);
    }

    function getBalance() external view returns(uint256) {
        return balances[msg.sender];
    }

    function getBalanceOf(address user) external view returns(uint256) {
        return balances[user];
    }

    function getContractBalance() external view returns(uint256) {
        return address(this).balance;
    }

    function pause() external onlyOwner {
        _pause();
    }

    function unpause() external onlyOwner {
        _unpause();
    }

    receive() external payable {
        balances[msg.sender] += msg.value;
        totalDeposits += msg.value;
        emit Deposit(msg.sender, msg.value);
    }
}
